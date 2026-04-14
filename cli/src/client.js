/**
 * HTTP client for Thunderbird CLI Bridge
 */

import { readFileSync, existsSync } from "fs";
import { homedir } from "os";
import { join } from "path";

// Config file paths — check both locations
const CONFIG_PATHS = [
  join(homedir(), ".config", "thunderbird-cli", "config.json"),
  join(homedir(), ".config", "thunderbird-cli-bridge", "config.json"),
];

function loadConfig() {
  const defaults = {
    host: "127.0.0.1",
    port: 7700,
    authToken: null,
    defaults: { limit: 25, fields: null, compact: false, maxBody: null },
  };

  const envHost = process.env.TB_BRIDGE_HOST;
  const envPort = process.env.TB_BRIDGE_PORT;
  const envToken = process.env.TB_AUTH_TOKEN;

  let fileConfig = {};
  for (const p of CONFIG_PATHS) {
    if (existsSync(p)) {
      try {
        fileConfig = JSON.parse(readFileSync(p, "utf-8"));
        break;
      } catch {}
    }
  }

  return {
    host: envHost || fileConfig.bridge?.host || fileConfig.host || defaults.host,
    port: parseInt(envPort || fileConfig.bridge?.httpPort || fileConfig.port || defaults.port),
    authToken: envToken || fileConfig.bridge?.authToken || fileConfig.authToken || defaults.authToken,
    defaults: { ...defaults.defaults, ...(fileConfig.defaults || {}) },
  };
}

const config = loadConfig();
const BASE_URL = `http://${config.host}:${config.port}`;

/**
 * Make API call to bridge
 */
export async function api(method, path, body = null, timeout = 30000) {
  const url = `${BASE_URL}${path}`;
  const headers = { "Content-Type": "application/json" };
  if (config.authToken) headers["Authorization"] = `Bearer ${config.authToken}`;
  // Tell the bridge how long it should wait for Thunderbird before giving up.
  // Without this header the bridge uses its own default (TB_BRIDGE_TIMEOUT or 120s).
  if (timeout) headers["X-TB-Timeout"] = String(timeout);

  const opts = { method, headers };
  if (body && (method === "POST" || method === "PUT")) {
    opts.body = JSON.stringify(body);
  }
  if (timeout) opts.signal = AbortSignal.timeout(timeout);

  let res;
  try {
    res = await fetch(url, opts);
  } catch (err) {
    if (err.name === "TimeoutError") {
      throw Object.assign(new Error("Request timed out"), { code: "TIMEOUT" });
    }
    if (err.code === "ECONNREFUSED" || err.cause?.code === "ECONNREFUSED") {
      throw Object.assign(new Error("Cannot connect to bridge. Is it running?"), {
        code: "BRIDGE_UNREACHABLE",
      });
    }
    throw err;
  }

  const data = await res.json();
  if (res.status >= 400) {
    const err = new Error(data.error || `HTTP ${res.status}`);
    err.code = data.code || (res.status === 503 ? "EXTENSION_DISCONNECTED" : "THUNDERBIRD_ERROR");
    throw err;
  }
  return data;
}

export function getConfig() {
  return config;
}

// ─── Output Transformations ────────────────────────────────────────

function pickFields(obj, fields) {
  const result = {};
  for (const f of fields) {
    if (f in obj) result[f] = obj[f];
  }
  return result;
}

function filterFields(data, fields) {
  if (!fields || !fields.length) return data;
  if (Array.isArray(data)) return data.map((item) => pickFields(item, fields));
  if (data && typeof data === "object") {
    if (data.messages) return { ...data, messages: data.messages.map((m) => pickFields(m, fields)) };
    if (data.thread) return { ...data, thread: data.thread.map((m) => pickFields(m, fields)) };
    return pickFields(data, fields);
  }
  return data;
}

function compactify(data) {
  if (Array.isArray(data)) return data.map(compactify);
  if (data && typeof data === "object") {
    const result = {};
    for (const [k, v] of Object.entries(data)) {
      if (v === null || v === undefined) continue;
      if (Array.isArray(v) && v.length === 0) continue;
      result[k] = compactify(v);
    }
    return result;
  }
  return data;
}

function truncateBody(data, maxChars) {
  if (!maxChars || maxChars <= 0) return data;
  if (data && typeof data === "object") {
    const result = { ...data };
    if (result.parts && typeof result.parts === "object") {
      result.parts = { ...result.parts };
      if (typeof result.parts.text === "string" && result.parts.text.length > maxChars) {
        result.parts.text = result.parts.text.slice(0, maxChars) + "\n...[truncated]";
        result.parts.textTruncated = true;
      }
    }
    if (typeof result.body === "string" && result.body.length > maxChars) {
      result.body = result.body.slice(0, maxChars) + "\n...[truncated]";
      result.bodyTruncated = true;
    }
    if (result.messages) result.messages = result.messages.map((m) => truncateBody(m, maxChars));
    return result;
  }
  return data;
}

// ─── Grid Table Formatting ─────────────────────────────────────────

function formatGrid(rows, { labelMin = 10, valueMin = 20, padding = 1 } = {}) {
  if (!rows.length) return "";

  const termWidth = process.stdout.columns || 80;
  const borderAndSep = 3; // │ + padding on each side = 1 + 1 + 1

  const maxLabel = Math.max(labelMin, ...rows.map((r) => r.label.length));
  const maxAvailableValue = termWidth - maxLabel - borderAndSep - (padding * 2);
  const targetValueWidth = Math.max(valueMin, ...rows.map((r) => {
    return Math.max(...String(r.value).split("\n").map((l) => l.length));
  }));
  const valueWidth = Math.min(targetValueWidth, maxAvailableValue);

  function wrapLine(text, width) {
    if (width <= 0) return [text];
    const lines = [];
    for (const raw of String(text).replace(/\r\n/g, "\n").replace(/\r/g, "").split("\n")) {
      if (raw.length <= width) { lines.push(raw); continue; }
      let line = "";
      for (const word of raw.split(/(\s+)/)) {
        if (line.length + word.length > width && line.length > 0) {
          lines.push(line);
          line = word.trimStart();
        } else {
          line += word;
        }
      }
      if (line) lines.push(line);
    }
    while (lines.length && !lines[lines.length - 1]) lines.pop();
    return lines;
  }

  const prepared = rows.map((r) => ({
    label: r.label,
    lines: wrapLine(r.value, valueWidth),
  }));

  const lw = maxLabel + padding * 2;
  const vw = valueWidth + padding * 2;

  const top = "┌" + "─".repeat(lw) + "┬" + "─".repeat(vw) + "┐";
  const mid = "├" + "─".repeat(lw) + "┼" + "─".repeat(vw) + "┤";
  const bot = "└" + "─".repeat(lw) + "┴" + "─".repeat(vw) + "┘";

  function pad(text, width) {
    const s = String(text);
    return " ".repeat(padding) + s + " ".repeat(Math.max(0, width - s.length - padding));
  }

  const parts = [top];
  for (let i = 0; i < prepared.length; i++) {
    const row = prepared[i];
    for (let j = 0; j < row.lines.length; j++) {
      const label = j === 0 ? row.label : "";
      parts.push("│" + pad(label, lw) + "│" + pad(row.lines[j], vw) + "│");
    }
    if (i < prepared.length - 1) parts.push(mid);
  }
  parts.push(bot);
  return parts.join("\n");
}

function formatMessageTable(msg) {
  function humanSize(bytes) {
    if (!bytes || bytes <= 0) return "";
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }

  const body = (msg.parts?.text || msg.body || "").replace(/\r\n/g, "\n").replace(/\r/g, "");
  const attachments = msg.parts?.attachments || msg.attachments || [];
  const rows = [
    { label: "ID", value: String(msg.id ?? "") },
    { label: "Subject", value: msg.subject || "" },
    { label: "From", value: msg.author || "" },
  ];
  if (msg.recipients?.length) {
    rows.push({ label: "To", value: msg.recipients.join("\n") });
  }
  if (msg.ccList?.length) {
    rows.push({ label: "CC", value: msg.ccList.join("\n") });
  }
  if (msg.bccList?.length) {
    rows.push({ label: "BCC", value: msg.bccList.join("\n") });
  }
  rows.push(
    { label: "Date", value: msg.date || "" },
    { label: "Read", value: msg.read ? "✓" : "✗" },
    { label: "Flagged", value: msg.flagged ? "✓" : "✗" },
    { label: "Junk", value: msg.junk ? "✓" : "✗" },
  );
  if (msg.size) {
    rows.push({ label: "Size", value: humanSize(msg.size) });
  }
  if (msg.folder) {
    const name = msg.folder.name;
    const path = msg.folder.path;
    const folder = (name && name !== path?.split("/").pop()) ? `${path} (${name})` : (path || name || "");
    rows.push({ label: "Folder", value: folder });
  }
  if (msg.tags?.length) {
    rows.push({ label: "Tags", value: msg.tags.join("\n") });
  }
  if (msg.priority) {
    rows.push({ label: "Priority", value: String(msg.priority) });
  }
  if (body) {
    rows.push({ label: "Body", value: body });
  }
  if (attachments.length) {
    rows.push({
      label: "Attachments",
      value: attachments.map((a) => {
        const name = a.name || a.fileName || "unnamed";
        const meta = [];
        if (a.contentType) meta.push(a.contentType);
        if (a.size) meta.push(humanSize(a.size));
        return meta.length ? `${name} (${meta.join(", ")})` : name;
      }).join("\n"),
    });
  }
  return formatGrid(rows);
}

/**
 * Format an ISO date string for display.
 * Defaults to local time; use utc=true for UTC.
 */
function formatDate(isoStr, utc = false) {
  if (!isoStr) return isoStr || "";
  if (utc) return isoStr.slice(0, 16);
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return isoStr;
  const pad = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/**
 * Recursively transform all "date" keys in data using formatDate.
 * Applies local/UTC formatting consistently across all output formats.
 */
function transformDates(data, utc = false) {
  if (Array.isArray(data)) return data.map(item => transformDates(item, utc));
  if (data && typeof data === "object") {
    const result = {};
    for (const [k, v] of Object.entries(data)) {
      result[k] = k === "date" ? formatDate(v, utc) : transformDates(v, utc);
    }
    return result;
  }
  return data;
}

// ─── Standard Output ───────────────────────────────────────────────

/**
 * Output data in standard {ok, data} format
 * @param {*} data - raw response data
 * @param {string} format - json|compact|table
 * @param {object} opts - {fields: string[], compact: bool, maxBody: number, raw: bool}
 */
export function output(data, format = "json", opts = {}) {
  if (opts.maxBody) data = truncateBody(data, opts.maxBody);
  if (opts.fields) data = filterFields(data, opts.fields);

  // Wrap in standard {ok, data} format unless raw
  if (!opts.raw) {
    if (data && data.error) {
      data = { ok: false, error: data.error, code: data.code || "THUNDERBIRD_ERROR" };
    } else {
      data = { ok: true, data };
    }
  }

  if (opts.compact) data = compactify(data);
  data = transformDates(data, opts.utc);

  switch (format) {
    case "compact":
      process.stdout.write(JSON.stringify(data) + "\n");
      break;
    case "table": {
      const inner = data?.data || data;
      if (Array.isArray(inner)) {
        console.table(inner);
      } else if (inner?.messages) {
        console.table(
          inner.messages.map((m) => ({
            id: m.id,
            from: m.author?.slice(0, 30),
            subject: m.subject?.slice(0, 50),
            date: m.date,
            read: m.read ? "✓" : "✗",
            folder: m.folder?.path,
          }))
        );
      } else if (inner?.subject && inner?.author) {
        process.stdout.write(formatMessageTable(inner) + "\n");
      } else {
        const rows = Object.entries(inner).map(([k, v]) => ({
          label: k,
          value: typeof v === "object" ? JSON.stringify(v) : String(v ?? ""),
        }));
        process.stdout.write(formatGrid(rows) + "\n");
      }
      break;
    }
    default:
      process.stdout.write(JSON.stringify(data, null, 2) + "\n");
  }
}

/**
 * Output error to stderr and exit
 */
export function outputError(err, format = "json") {
  const data = {
    ok: false,
    error: err.message || String(err),
    code: err.code || "UNKNOWN",
  };
  process.stderr.write(JSON.stringify(data, null, 2) + "\n");
  process.exit(1);
}

/**
 * Parse relative date strings (7d, 2w, 3m, 1y, today, yesterday) to ISO dates
 */
export function parseRelativeDate(input) {
  if (!input) return input;
  const now = new Date();
  const lower = input.toLowerCase().trim();
  if (lower === "today") return new Date(now.getFullYear(), now.getMonth(), now.getDate()).toISOString();
  if (lower === "yesterday") {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    d.setDate(d.getDate() - 1);
    return d.toISOString();
  }
  const match = lower.match(/^(\d+)([dwmy])$/);
  if (match) {
    const n = parseInt(match[1]);
    const unit = match[2];
    const d = new Date(now);
    if (unit === "d") d.setDate(d.getDate() - n);
    else if (unit === "w") d.setDate(d.getDate() - n * 7);
    else if (unit === "m") d.setMonth(d.getMonth() - n);
    else if (unit === "y") d.setFullYear(d.getFullYear() - n);
    return d.toISOString();
  }
  return input; // assume ISO date
}
