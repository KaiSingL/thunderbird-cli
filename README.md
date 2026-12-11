# thunderbird-cli

> CLI for Thunderbird email — built for humans and AI agents.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![Node](https://img.shields.io/badge/node-%3E%3D20-brightgreen)](https://nodejs.org)
[![Thunderbird](https://img.shields.io/badge/thunderbird-128%2B-blue)](https://www.thunderbird.net)

<!-- TODO: add demo.gif — see assets/README.md for recording instructions -->

## Why

IMAP libraries force you to manage credentials, OAuth flows, and sync state — dangerous for automation. **Thunderbird already solves all of that.** This CLI exposes Thunderbird's capabilities as 40 simple commands — equally usable from a shell prompt or by an AI agent.

Tested at scale: **22 accounts, 249,000+ messages, 86,000+ unread** — all managed live through a single CLI.

## Features

- 🔐 **Zero credential exposure** — all IMAP/SMTP stays in Thunderbird
- 📨 **40 CLI commands** — read, search, compose, reply, edit drafts, bulk ops, folder CRUD, attachments, extension reload
- 🤖 **AI-agent friendly** — works with any AI agent via server or shell
- 🛡️ **Safe by default** — compose/reply/forward save as drafts; delete/archive mark messages read; permanent delete requires `--confirm`
- 🎯 **Token-optimized** — `--fields` selection, `--compact` mode, `--max-body` truncation
- ⚡ **Fast on large folders** — server-side sort (TB 148+), indexed `--unread`/`--flagged` filtering, `--subject`/`--from` search; 50k-message folders respond in <2s
- 🏠 **Localhost-only** — no cloud, no telemetry, nothing leaves your machine
- ✅ **Thunderbird 128+** — signed and approved on addons.thunderbird.net
- 🧪 **90 tests** — 54 CLI/bridge + 36 integration tests

## Quick Start

```bash
# 1. Clone and run the setup script
git clone https://github.com/vitalio-sh/thunderbird-cli
cd thunderbird-cli

# macOS / Linux:
./setup.sh

# Windows (PowerShell):
.\setup.ps1
```

The setup script will install dependencies, set up the `tb` command globally, and print next steps (including how to install the Thunderbird extension).

**Manual alternative** (if you prefer to run each step yourself):

```bash
npm install                    # install all workspace dependencies
cd cli && npm link && cd ..    # make 'tb' available globally
```

Then install the Thunderbird extension:

```bash
npm run build:xpi   # produces dist/thunderbird-cli-bridge-<version>.xpi
```

1. Open Thunderbird → **Add-ons and Themes**
2. Click ⚙ → **Install Add-on From File…**
3. Select the built `.xpi` from `dist/`

```bash
# Verify everything works
tb health
tb stats
```

Full setup guide (including background service, Docker, troubleshooting): **[docs/SETUP.md](docs/SETUP.md)**

## Usage

```bash
# How many unread across all accounts?
tb stats

# Find invoices from AWS in the last 30 days
tb search "invoice" --from aws --since 30d --fields id,author,subject,date

# Read a message (token-efficient — headers + text only, max 500 chars)
tb read 89900 --max-body 500

# Reply as draft (never auto-sends)
tb reply 89900 --body "Thanks, I'll review tomorrow"

# Edit an existing draft (saves as a NEW draft; original is left in Drafts)
tb edit 12001 --body "Revised body — please review"
tb read 12003                                   # verify the edited draft
tb delete 12001                                 # cleanup original (or --permanent --confirm)

# Delete/archive (marked read by default; --keep-unread to leave unread)
tb delete 12001
tb archive 12005 --keep-unread

# Download a PDF attachment
tb attachment-download 11 1.2 --output invoice.pdf

# Bulk archive old newsletters
tb bulk move "account1://INBOX" "account1://Archive" \
  --from "newsletter@" --older-than 30

# Reload the extension after editing code (waits for reconnection)
tb extension-reload
```

Full command reference: **[docs/COMMANDS.md](docs/COMMANDS.md)**

## How It Works

```
                                             ┌─── Thunderbird Desktop
                                             │    (your accounts)
Host (macOS / Linux / Windows):              │
                                             ↓
  You ──────────────────────────→ tb CLI ────┐
  Scripts / AI agents ───────────→ tb CLI ────┤─→ Bridge ─→ Extension ─→ messenger.*
                                               HTTP :7700  WebSocket :7701
```

| Component | Role |
|---|---|
| **Extension** (`extension/`) | Thunderbird WebExtension. Calls `messenger.*` APIs. 45 route handlers. |
| **Bridge** (`bridge/`) | HTTP↔WebSocket proxy daemon. Request forwarding + event system for push messages. |
| **CLI** (`cli/`) | `tb` command — 40 commands. Thin HTTP client. JSON output. |
| **Server** (`mcp/`) | Optional server for AI agents — 13 curated tools. |

Thunderbird is the source of truth. The CLI never caches or stores email data.

## AI Agent Integration

The `tb` CLI works directly from any shell. For AI agents that support tool servers, add to your agent config (`~/Library/Application Support/Claude/claude_desktop_config.json` on macOS):

```json
{
  "mcpServers": {
    "thunderbird": {
      "command": "node",
      "args": ["/absolute/path/to/thunderbird-cli/mcp/src/server.js"]
    }
  }
}
```

Then ask your agent:

> *"How many unread emails do I have?"*
> *"Find invoices from AWS last month"*
> *"Reply to message 118 saying I'll attend — save as draft"*
> *"Download the PDF attachment from message 245"*

Full guide: **[mcp/README.md](mcp/README.md)**

## Documentation

| Doc | What's inside |
|---|---|
| [docs/SETUP.md](docs/SETUP.md) | Installation, background service, Docker, troubleshooting |
| [docs/COMMANDS.md](docs/COMMANDS.md) | Full reference for all 40 CLI commands |
| [docs/CLAUDE.md](docs/CLAUDE.md) | AI-agent-focused quick reference + security rules |
| [mcp/README.md](mcp/README.md) | AI agent integration guide |
| [SPEC.md](SPEC.md) | Full technical specification |
| [SECURITY.md](SECURITY.md) | Threat model, prompt-injection defenses |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Dev setup, code style, PR process |
| [CHANGELOG.md](CHANGELOG.md) | Release notes |

## Contributing

Contributions welcome. Please open an issue first to discuss non-trivial changes. See [CONTRIBUTING.md](CONTRIBUTING.md) for local dev setup and the 90-test suite.

## License

MIT — see [LICENSE](LICENSE)