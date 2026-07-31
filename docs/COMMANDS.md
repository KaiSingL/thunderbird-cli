# CLI Command Reference

All 40 commands in the `tb` CLI. For the quick tour, see the [main README](../README.md). For AI-agent-focused usage, see [CLAUDE.md](CLAUDE.md).

## Global Options

```bash
tb [command] [options]
  -f, --format <type>      # json (default piped) | table (default TTY) | compact (alias for json)
  --fields <preset>        # short | full | comma-separated fields
  --pretty                 # pretty-print JSON (2-space indent)
  --envelope               # wrap output in {ok, data} envelope
  --verbose                # include null values and empty arrays
  --max-body <chars>       # truncate message bodies
  --timeout <ms>           # request timeout (default: 30000)
  --utc                    # display dates in UTC
```

## Connection & Status

```bash
tb health                  # check bridge + extension status
tb bridge-status           # bridge-only status (works without extension)
tb extension-reload        # reload the Thunderbird extension (waits for reconnection)
tb extension-reload --no-wait     # fire-and-forget (don't wait for reconnect)
tb extension-reload --timeout 60000  # custom reconnect timeout (ms)
```

## Accounts & Identities

```bash
tb accounts                # list all email accounts
tb account <accountId>     # get account details
tb identities              # list all identities (for --from)
```

## Folders

```bash
tb folders <accountId>                    # list folders for account
tb folders --all                          # list all folders across all accounts
tb folder-info <folderId>                 # folder details with message counts
tb folder-create <parentFolderId> <name>  # create subfolder
tb folder-rename <folderId> <newName>     # rename folder
tb folder-delete <folderId> --confirm     # delete folder (requires --confirm)
```

## Stats & Overview

```bash
tb stats                   # global overview (accounts, unread, totals)
tb stats <accountId>       # per-account stats
tb stats --folders         # include per-folder breakdown
```

## Search

```bash
tb search <query> [options]
  -a, --account <id>       # limit to account
  --folder <id>            # limit to folder
  --from <address>         # filter by sender
  --to <address>           # filter by recipient
  --subject <text>         # filter by subject
  --unread                 # unread only
  --flagged                # flagged/starred only
  --tag <tag>              # filter by tag
  --since <date>           # from date (ISO or relative: 7d, 2w, 3m, today, yesterday)
  --until <date>           # to date
  --has-attachment         # only messages with attachments
  --size-min <bytes>       # minimum message size
  --size-max <bytes>       # maximum message size
  --include-junk           # include junk (excluded by default)
  -l, --limit <n>          # max results (default: 25)
```

## List Messages

```bash
tb list <folderId> [options]
  --unread                 # unread only
  --flagged                # flagged only
  --offset <n>             # skip first N (pagination)
  --sort <field>           # date | from | subject | size
  --sort-order <dir>       # asc | desc
  -l, --limit <n>          # max results (default: 25)
```

## Read Messages

```bash
tb read <messageId>                   # default: headers + text body + attachments
tb read <messageId> --headers         # headers only (cheapest)
tb read <messageId> --full            # include HTML body
tb read <messageId> --raw             # raw RFC822
tb read <messageId> --body-only       # just text, no JSON wrapper
tb read <messageId> --check-download  # check download state

tb read-batch <id1,id2,id3>           # read multiple messages at once
tb thread <messageId>                 # full conversation thread
```

## Recent / Timeline

```bash
tb recent [options]
  --hours <n>              # lookback period (default: 24)
  --unread                 # unread only
  --account <id>           # filter by account
  -l, --limit <n>          # max results (default: 50)
```

## Move, Copy, Delete, Archive

```bash
tb move <messageIds> <folderId>               # move (comma-separated IDs)
tb copy <messageIds> <folderId>               # copy
tb delete <messageIds>                        # delete (to trash, marked read by default)
tb delete <messageIds> --keep-unread          # delete to trash, keep unread state
tb delete <messageIds> --permanent --confirm  # permanent delete
tb archive <messageIds>                       # archive (marked read by default)
tb archive <messageIds> --keep-unread         # archive, keep unread state
```

## Mark & Tags

```bash
tb mark <messageIds> --read           # mark read (supports batch)
tb mark <messageIds> --unread         # mark unread
tb mark <messageIds> --flagged        # flag/star
tb mark <messageIds> --unflagged      # unflag
tb mark <messageIds> --junk           # mark junk
tb mark <messageIds> --not-junk       # mark not junk

tb tags                               # list available tags
tb tag <messageId> <tagKey>           # add tag
tb tag <messageId> <tagKey> --remove  # remove tag
tb tag-create <key> <label> <color>   # create new tag
```

## Compose, Reply, Forward

Default mode is **draft** (saves to Drafts folder without opening UI).

```bash
tb compose [options]
  --to <address>           # required, comma-separated for multiple
  --cc <address>           # CC
  --bcc <address>          # BCC
  --subject <text>         # subject line
  --body <text>            # message body (inline)
  --body-file <path>       # read body from file
  --html                   # treat body as HTML
  --from <identityId>      # send from specific identity (see: tb identities)
  --priority <level>       # highest | high | normal | low | lowest
  --draft                  # save as draft (default)
  --open                   # open in Thunderbird compose window
  --send                   # send immediately

tb reply <messageId> [options]
  --body <text>            # reply text
  --body-file <path>       # read from file
  --all                    # reply to all
  --draft / --open / --send

tb forward <messageId> [options]
  --to <address>           # required
  --body <text>            # additional text
  --draft / --open / --send

tb edit <messageId> [options]
  --to <address>           # replace To (comma-separated)
  --cc <address>           # replace CC
  --bcc <address>          # replace BCC
  --subject <text>         # replace subject
  --body <text>            # replace body
  --body-file <path>       # read body from file
  --html                   # treat body as HTML
  --from <identityId>      # change sending identity
  --priority <level>       # highest | high | normal | low | lowest
  --draft                  # save as draft (default)
  --open                   # open in Thunderbird compose window
  --send                   # send immediately

# Only drafts (folder type drafts). Pass only fields to change.
# After save, messageId may change (IMAP) — use returned messageId.
# At least one field required unless --open.
```

## Attachments

```bash
tb attachments <messageId>                                     # list attachments
tb attachment-download <messageId> <partName> --output <path>  # download one
tb attachment-download <messageId> --all --output-dir <dir>    # download all
```

## Fetch & Sync

```bash
tb fetch <messageId>                      # force download from IMAP
tb fetch --folder <folderId> --limit <n>  # batch fetch
tb download-status <messageId>            # check: full | headers_only

tb sync <folderId>                        # trigger folder sync
tb sync --all                             # sync all accounts
tb sync-status <folderId>                 # check sync status
```

## Contacts

```bash
tb contacts                               # list all contacts
tb contacts --book <bookId> --limit <n>   # filter by address book
tb contacts-search <query>                # search contacts
tb contact <contactId>                    # contact details
```

## Bulk Operations

```bash
tb bulk mark-read <folderId> [-l <n>]                             # mark all read
tb bulk move <from> <to> [--older-than <days>] [--from <addr>] [--subject <pat>]
tb bulk delete <folderId> --confirm [--older-than <days>] [--from <addr>]
tb bulk tag <folderId> <tagKey> [--older-than <days>] [--from <addr>]
tb bulk fetch <folderId> [-l <n>]                                 # force IMAP download
```

## Output Format

**Default behavior (v2):**
- **TTY (interactive):** table format with colors and summary lines
- **Piped (non-TTY):** compact JSON, no envelope, nulls stripped
- **Field selection:** `search`, `list`, and `recent` default to `short` fields (`id, author, subject, date, read, flagged, tags`)

```json
// Compact JSON (piped) — bare data, no envelope
{"id":1,"author":"boss@co.com","subject":"Re: Q3 report","date":"2026-04-15T09:30","read":true,"flagged":false}

// Table (TTY) — readable with summary
5 messages (2 unread)
┌──────────────┬──────────────────────────────────────────┐
│ ID           │ Subject                                  │
└──────────────┴──────────────────────────────────────────┘
```

**Error format** (always uses envelope):
```json
{"ok":false,"error":"Message not found","code":"NOT_FOUND"}
```

> **Note:** `--compact` is deprecated (now default behavior) but still accepted.

### Restoring v1 behavior

```bash
tb search "invoice" --format json --pretty --envelope --verbose --fields full
#  = old JSON with: pretty indent, {ok,data} envelope, nulls included, all fields
```

### Token Optimization

```bash
# Short fields (default for search/list/recent)
tb search "invoice" --fields short

# Specific fields only
tb search "invoice" --fields id,subject,date

# All fields (override default short)
tb search "invoice" --fields full

# Pretty-print JSON
tb stats --pretty

# Envelope format for programmatic parsing
tb accounts --envelope

# Include nulls and empty arrays
tb read 123 --verbose

# Body truncation
tb read 123 --max-body 2000
```

## Environment Variables

| Variable | Default | Purpose |
|----------|---------|---------|
| `TB_BRIDGE_HOST` | `127.0.0.1` | Bridge host (`host.docker.internal` in Docker) |
| `TB_BRIDGE_PORT` | `7700` | Bridge HTTP port |
| `TB_AUTH_TOKEN` | (none) | Auth token for bridge |

Config file: `~/.config/thunderbird-cli/config.json`

## Error Codes

| Code | Meaning |
|------|---------|
| `BRIDGE_UNREACHABLE` | Bridge is not running |
| `EXTENSION_DISCONNECTED` | Thunderbird extension not connected |
| `TIMEOUT` | Request timed out (30s default) |
| `NOT_FOUND` | Message/folder/account not found |
| `INVALID_ARGS` | Bad arguments or missing `--confirm` |
| `THUNDERBIRD_ERROR` | Error from Thunderbird messenger API |
| `EVENT_TIMEOUT` | Bridge event long-poll timed out |
| `RECONNECT_TIMEOUT` | Extension did not reconnect after reload |
