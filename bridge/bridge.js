#!/usr/bin/env node

/**
 * Thunderbird CLI Bridge Server
 *
 * HTTP server (port 7700) for CLI requests.
 * WebSocket server (port 7701) for Thunderbird extension.
 * Forwards: CLI HTTP → WebSocket → Extension → response.
 *
 * Usage: node bridge.js [--port 7700] [--ws-port 7701] [--host 127.0.0.1]
 *
 * Environment variables:
 *   TB_BRIDGE_PORT      HTTP port (default: 7700)
 *   TB_BRIDGE_WS_PORT   WebSocket port (default: 7701)
 *   TB_BRIDGE_HOST      bind host (default: 127.0.0.1)
 *   TB_BRIDGE_TIMEOUT   default per-request timeout in ms (default: 120000)
 *   TB_AUTH_TOKEN        if set, all requests must include Authorization: Bearer <token>
 *
 * Per-request override: HTTP clients can pass `X-TB-Timeout: <ms>` header.
 *
 * Programmatic usage:
 *   import { startBridge } from "./bridge.js";
 *   const { httpServer, wss, close } = await startBridge({ port: 7700, wsPort: 7701 });
 */

import { createServer } from "http";
import { WebSocketServer } from "ws";
import { randomUUID } from "crypto";
import { EventEmitter } from "events";
import { pathToFileURL } from "url";

// ─── Helper: resolve CLI arg value ────────────────────────────────

function cliArg(name) {
  return process.argv.find((_, i, a) => a[i - 1] === name);
}

// ─── startBridge ──────────────────────────────────────────────────

export async function startBridge(opts = {}) {
  const HTTP_PORT = parseInt(
    opts.port ?? process.env.TB_BRIDGE_PORT ?? cliArg("--port") ?? "7700"
  );
  const WS_PORT = parseInt(
    opts.wsPort ?? process.env.TB_BRIDGE_WS_PORT ?? cliArg("--ws-port") ?? "7701"
  );
  const HOST = opts.host ?? process.env.TB_BRIDGE_HOST ?? cliArg("--host") ?? "127.0.0.1";
  const DEFAULT_TIMEOUT = parseInt(process.env.TB_BRIDGE_TIMEOUT || "120000");

  let extensionSocket = null;
  const pending = new Map(); // id → { resolve, reject, timer }

  // Event system: unsolicited push messages from extension
  const eventEmitter = new EventEmitter();
  eventEmitter.setMaxListeners(50);
  const recentEvents = [];
  const MAX_RECENT_EVENTS = 100;

  // ─── WebSocket Server (for extension) ───────────────────────────────

  const wss = new WebSocketServer({ host: HOST, port: WS_PORT });

  wss.on("connection", (ws) => {
    console.log("[bridge] Extension connected");
    extensionSocket = ws;

    ws.on("message", (data) => {
      try {
        const msg = JSON.parse(data.toString());

        // Response to a pending request (has matching id)
        if (msg.id !== undefined) {
          const p = pending.get(msg.id);
          if (p) {
            pending.delete(msg.id);
            clearTimeout(p.timer);
            if (msg.error) {
              p.reject(msg.error);
            } else {
              p.resolve(msg.result);
            }
          }
          return;
        }

        // Unsolicited event from extension
        if (msg.type === "event") {
          const event = {
            name: msg.name,
            data: msg.data || {},
            receivedAt: Date.now(),
          };
          recentEvents.push(event);
          if (recentEvents.length > MAX_RECENT_EVENTS) recentEvents.shift();
          eventEmitter.emit("event", event);
        }
      } catch (e) {
        console.error("[bridge] Bad message from extension:", e.message);
      }
    });

    ws.on("close", () => {
      console.log("[bridge] Extension disconnected");
      if (extensionSocket === ws) extensionSocket = null;
    });
  });

  // ─── Forward request to extension ───────────────────────────────────

  function forwardToExtension(method, path, body, timeoutMs = DEFAULT_TIMEOUT) {
    return new Promise((resolve, reject) => {
      if (!extensionSocket || extensionSocket.readyState !== 1) {
        reject({ message: "Thunderbird extension not connected. Is Thunderbird running?" });
        return;
      }
      const id = randomUUID();
      const timer = setTimeout(() => {
        pending.delete(id);
        reject({ message: `Request timed out (${Math.round(timeoutMs / 1000)}s)` });
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      extensionSocket.send(JSON.stringify({ id, method, path, body }));
    });
  }

  // ─── HTTP Server (for CLI) ──────────────────────────────────────────

  const httpServer = createServer(async (req, res) => {
    // CORS headers
    res.setHeader("Access-Control-Allow-Origin", `http://${HOST}:${HTTP_PORT}`);
    res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
    res.setHeader("Access-Control-Allow-Headers", "Content-Type, Authorization, X-TB-Timeout");
    res.setHeader("Content-Type", "application/json");

    if (req.method === "OPTIONS") {
      res.writeHead(200);
      res.end();
      return;
    }

    // Auth token enforcement (backwards-compatible: no token set = allow all)
    const AUTH_TOKEN = process.env.TB_AUTH_TOKEN;
    if (AUTH_TOKEN) {
      const header = req.headers["authorization"];
      if (header !== `Bearer ${AUTH_TOKEN}`) {
        res.writeHead(401);
        res.end(JSON.stringify({ error: "Unauthorized: invalid or missing auth token" }));
        return;
      }
    }

    // Bridge status endpoint (doesn't need extension)
    if (req.url === "/bridge/status") {
      const status = {
        bridge: "running",
        extension: extensionSocket ? "connected" : "disconnected",
        httpPort: HTTP_PORT,
        wsPort: WS_PORT,
        defaultTimeoutMs: DEFAULT_TIMEOUT,
      };
      res.writeHead(200);
      res.end(JSON.stringify(status));
      return;
    }

    // Events endpoint (long-poll for extension-pushed events)
    if (req.url.startsWith("/bridge/events")) {
      const url = new URL(req.url, `http://${HOST}:${HTTP_PORT}`);
      const waitName = url.searchParams.get("wait");
      const since = parseInt(url.searchParams.get("since") || "0");
      const eventTimeoutMs = Math.min(
        parseInt(url.searchParams.get("timeout") || "30000"),
        120000
      );

      // No wait param — return all recent events since timestamp
      if (!waitName) {
        res.writeHead(200);
        res.end(JSON.stringify({
          events: recentEvents.filter((e) => e.receivedAt >= since),
        }));
        return;
      }

      // Check buffer first (event may have already arrived)
      const found = recentEvents.find(
        (e) => e.name === waitName && e.receivedAt >= since
      );
      if (found) {
        res.writeHead(200);
        res.end(JSON.stringify({ event: found }));
        return;
      }

      // Long-poll: wait for matching event
      let resolved = false;
      const onEvent = (event) => {
        if (resolved) return;
        if (event.name === waitName && event.receivedAt >= since) {
          resolved = true;
          cleanup();
          res.writeHead(200);
          res.end(JSON.stringify({ event }));
        }
      };
      const timer = setTimeout(() => {
        if (resolved) return;
        resolved = true;
        cleanup();
        res.writeHead(408);
        res.end(JSON.stringify({ error: "Event timeout", code: "EVENT_TIMEOUT" }));
      }, eventTimeoutMs);
      function cleanup() {
        clearTimeout(timer);
        eventEmitter.off("event", onEvent);
      }
      eventEmitter.on("event", onEvent);
      req.on("close", cleanup);
      return;
    }

    // Read body
    let body = "";
    for await (const chunk of req) body += chunk;

    let parsedBody = null;
    if (body.trim()) {
      try {
        parsedBody = JSON.parse(body);
      } catch (e) {
        res.writeHead(400);
        res.end(JSON.stringify({ error: "Invalid JSON body" }));
        return;
      }
    }

    // Per-request timeout override via X-TB-Timeout header
    let timeoutMs = DEFAULT_TIMEOUT;
    const headerTimeout = req.headers["x-tb-timeout"];
    if (headerTimeout) {
      const parsed = parseInt(headerTimeout);
      if (parsed > 0) timeoutMs = parsed;
    }

    // Forward to extension
    try {
      const result = await forwardToExtension(req.method, req.url, parsedBody, timeoutMs);
      res.writeHead(200);
      res.end(JSON.stringify(result));
    } catch (err) {
      const status = err.message?.includes("not connected") ? 503 : 500;
      res.writeHead(status);
      res.end(JSON.stringify({ error: err.message || "Unknown error" }));
    }
  });

  await new Promise((resolve) => {
    httpServer.listen(HTTP_PORT, HOST, () => {
      console.log(`[bridge] HTTP server on http://${HOST}:${HTTP_PORT}`);
      console.log(`[bridge] WebSocket server on ws://${HOST}:${WS_PORT}`);
      console.log(`[bridge] Default timeout: ${DEFAULT_TIMEOUT}ms (override via TB_BRIDGE_TIMEOUT env or X-TB-Timeout header)`);
      console.log(`[bridge] Waiting for Thunderbird extension to connect...`);
      resolve();
    });
  });

  return {
    httpServer,
    wss,
    close() {
      // Reject any pending requests so callers don't hang
      for (const [id, p] of pending) {
        clearTimeout(p.timer);
        p.reject({ message: "Bridge shutting down" });
      }
      pending.clear();

      return new Promise((resolveClose, rejectClose) => {
        let outstanding = 2;
        let failed = false;
        const done = (err) => {
          if (err && !failed) { failed = true; rejectClose(err); return; }
          if (--outstanding === 0 && !failed) resolveClose();
        };
        httpServer.close(done);
        wss.close(done);
      });
    },
  };
}

// ─── CLI entrypoint (only when run directly) ──────────────────────

const _entryHref = process.argv[1]
  ? pathToFileURL(process.argv[1]).href.toLowerCase()
  : "";
if (_entryHref === import.meta.url.toLowerCase()) {
  startBridge().catch((err) => {
    console.error("[bridge] Fatal:", err);
    process.exit(1);
  });
}
