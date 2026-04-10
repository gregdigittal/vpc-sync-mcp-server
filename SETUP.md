# VPC Sync MCP Server v2 — Setup & Deployment Guide

## Overview

A stateless Streamable HTTP MCP server running on a Hetzner VPC. Claude Desktop on Mac connects via SSH tunnel. No OAuth, no public exposure — auth is a Bearer token over the tunnel.

**Server location:** `~/vpc-sync-mcp-server-v2/`
**Port:** 3847 (bound to 127.0.0.1 only)
**Transport:** MCP Streamable HTTP (SSE + JSON)
**Tools:** 13 `vpc_*` tools (TMUX, filesystem, prompts, context, workflow)

---

## 1. VPC-Side Setup

### 1.1 Prerequisites

- Node.js 20+ (for `crypto.randomUUID()`)
- tmux
- better-sqlite3 build tools: `sudo apt install build-essential python3`

### 1.2 Install Dependencies

```bash
cd ~/vpc-sync-mcp-server-v2
npm install
```

### 1.3 Build

```bash
npm run build
```

Output goes to `dist/`. Rebuild after any source change.

### 1.4 Generate API Key and Create `.env`

First, generate a 64-character hex API key:

```bash
export VPC_KEY=$(openssl rand -hex 32)
echo "Your API key: $VPC_KEY"
```

Save this key — you'll need it later for the Claude Desktop config on your Mac.

Now create the `.env` file with the generated key:

```bash
cat > ~/vpc-sync-mcp-server-v2/.env << EOF
VPC_SYNC_API_KEY=$VPC_KEY
VPC_SYNC_BASE_DIR=/home/gregmorris
VPC_SYNC_DB_PATH=/home/gregmorris/vpc-sync-mcp-server-v2/vpc-sync.db
PORT=3847
BIND=127.0.0.1
EOF
```

Verify it was created correctly:

```bash
cat ~/vpc-sync-mcp-server-v2/.env
```

The `.env` file is gitignored. Never commit it.

### 1.5 Start the Server

```bash
tmux new-session -d -s mcp-server -c ~/vpc-sync-mcp-server-v2 \
  "set -a; source .env; set +a; node dist/index.js 2>&1 | tee server.log"
```

This starts the server in a detached tmux session named `mcp-server`, logging all output to both stdout (visible in tmux) and `server.log`.

### 1.6 Stop the Server

```bash
tmux send-keys -t mcp-server C-c
```

Or kill the session entirely:

```bash
tmux kill-session -t mcp-server
```

### 1.7 Restart the Server

```bash
tmux kill-session -t mcp-server 2>/dev/null
tmux new-session -d -s mcp-server -c ~/vpc-sync-mcp-server-v2 \
  "set -a; source .env; set +a; node dist/index.js 2>&1 | tee server.log"
```

### 1.8 Rebuild and Restart (after code changes)

```bash
cd ~/vpc-sync-mcp-server-v2
npm run build
tmux kill-session -t mcp-server 2>/dev/null
tmux new-session -d -s mcp-server -c ~/vpc-sync-mcp-server-v2 \
  "set -a; source .env; set +a; node dist/index.js 2>&1 | tee server.log"
```

### 1.9 View Live Logs

```bash
# Attach to tmux session (Ctrl-B D to detach)
tmux attach -t mcp-server

# Or tail the log file from another terminal
tail -f ~/vpc-sync-mcp-server-v2/server.log
```

### 1.10 Health Check

```bash
curl -s http://127.0.0.1:3847/health | python3 -m json.tool
```

Expected response:

```json
{
    "status": "ok",
    "server": "vpc-sync-mcp-server",
    "version": "2.0.0",
    "tools": 13,
    "sessions": 0,
    "uptime": 120.5
}
```

---

## 2. Mac-Side Setup

### 2.1 SSH Tunnel

Open a terminal on the Mac and run:

```bash
ssh -N -L 3847:127.0.0.1:3847 gregmorris@77.42.45.197
```

This forwards Mac `localhost:3847` to VPC `127.0.0.1:3847`. Keep this terminal open.

**To run the tunnel in the background:**

```bash
ssh -fN -L 3847:127.0.0.1:3847 gregmorris@77.42.45.197
```

**To make it persistent across reboots**, add to `~/.ssh/config` on the Mac:

```
Host vpc-mcp-tunnel
    HostName 77.42.45.197
    User gregmorris
    LocalForward 3847 127.0.0.1:3847
    ServerAliveInterval 60
    ServerAliveCountMax 3
    ExitOnForwardFailure yes
```

Then run `ssh -fN vpc-mcp-tunnel`.

### 2.2 Verify Tunnel

From the Mac:

```bash
curl -s http://localhost:3847/health
```

Should return the same JSON as the VPC health check. If it times out, the tunnel is not running.

### 2.3 Claude Desktop Configuration

Edit `~/Library/Application Support/Claude/claude_desktop_config.json` on the Mac.

**Option A — Using `mcp-remote` (recommended, widely compatible):**

```json
{
  "mcpServers": {
    "vpc-sync": {
      "command": "npx",
      "args": [
        "mcp-remote",
        "http://localhost:3847/mcp",
        "--header",
        "Authorization: Bearer <YOUR_API_KEY>"
      ]
    }
  }
}
```

Replace `<YOUR_API_KEY>` with the value of `VPC_SYNC_API_KEY` from the VPC `.env` file.

**Option B — Native URL config (if your Claude Desktop version supports it):**

```json
{
  "mcpServers": {
    "vpc-sync": {
      "url": "http://localhost:3847/mcp",
      "headers": {
        "Authorization": "Bearer <YOUR_API_KEY>"
      }
    }
  }
}
```

After saving, restart Claude Desktop. The 13 `vpc_*` tools should appear in the tools list.

### 2.4 Verify Connection from Claude Desktop

Ask Claude Desktop to run any read-only tool:

> "Use the vpc_list_sessions tool to show me what TMUX sessions are running on the VPC."

Check the VPC server log — you should see the request logged:

```
[2026-04-10T...] [INFO] HTTP POST /mcp session=... content-type=application/json
[2026-04-10T...] [INFO] TOOL vpc_list_sessions filter="(none)"
[2026-04-10T...] [INFO] TOOL vpc_list_sessions → OK count=4
```

---

## 3. Tool Reference

| Tool | Category | Read-only | Description |
|------|----------|-----------|-------------|
| `vpc_push_prompt` | Prompts | No | Push prompt to context store, optionally dispatch to TMUX |
| `vpc_pull_results` | Prompts | Yes | Pull execution results/logs for a prompt |
| `vpc_list_prompts` | Prompts | Yes | List prompts with project/status/tag filters |
| `vpc_list_sessions` | TMUX | Yes | List active TMUX sessions |
| `vpc_session_capture` | TMUX | Yes | Capture pane scrollback buffer |
| `vpc_send_to_session` | TMUX | No | Send text/command to a TMUX pane |
| `vpc_sync_context` | Context | No | Push/pull structured project context blob |
| `vpc_list_projects` | Context | Yes | List projects with prompt counts and active sessions |
| `vpc_read_file` | Filesystem | Yes | Read a file within the base directory |
| `vpc_write_file` | Filesystem | No | Write a file within the base directory |
| `vpc_list_dir` | Filesystem | Yes | List directory contents with glob/recursion |
| `vpc_dispatch_workflow` | Workflow | No | Store prompt, write files, dispatch to TMUX session |
| `vpc_get_status` | Workflow | Yes | Holistic VPC status: sessions, prompts, disk, uptime |

---

## 4. Troubleshooting

### Server won't start

```bash
# Check if port is already in use
fuser 3847/tcp

# Kill the process holding it
fuser -k 3847/tcp

# Check for syntax errors
cd ~/vpc-sync-mcp-server-v2 && npx tsc --noEmit
```

### Claude Desktop can't connect

1. **Is the tunnel open?**
   ```bash
   # On Mac
   curl -s http://localhost:3847/health
   ```
   If this fails, the SSH tunnel is down. Re-establish it.

2. **Is the server running?**
   ```bash
   # On VPC
   tmux list-sessions | grep mcp-server
   curl -s http://127.0.0.1:3847/health
   ```

3. **Is the API key correct?**
   Check the VPC `.env` file and compare with the Claude Desktop config. They must match exactly.

4. **Check the server log for errors:**
   ```bash
   tail -50 ~/vpc-sync-mcp-server-v2/server.log
   ```
   Look for `[WARN] Auth failed` (wrong key) or `[ERROR]` lines.

### Tool calls fail silently in Claude Desktop

Check the VPC server log. Every tool call is logged:

```bash
grep "TOOL" ~/vpc-sync-mcp-server-v2/server.log | tail -20
```

If no TOOL lines appear, the request never reached the server — the issue is in the tunnel or Claude Desktop config.

### Database issues

The SQLite database is at the path set in `VPC_SYNC_DB_PATH`. To reset it:

```bash
rm ~/vpc-sync-mcp-server-v2/vpc-sync.db
# Restart server — schema is auto-created on first connection
```

### Port conflict after crash

If the server crashes without cleanup:

```bash
fuser -k 3847/tcp
# Then restart per section 1.7
```

---

## 5. File Layout

```
~/vpc-sync-mcp-server-v2/
├── src/
│   ├── index.ts              ← Entry point: Express server, session mgmt, auth
│   ├── constants.ts          ← Port, API key, limits, paths
│   ├── types.ts              ← TypeScript interfaces
│   ├── log.ts                ← Logging helpers (tool calls, requests)
│   ├── schemas/
│   │   └── tools.ts          ← Zod schemas for all tool inputs
│   ├── services/
│   │   ├── database.ts       ← SQLite (better-sqlite3), project/prompt CRUD
│   │   ├── filesystem.ts     ← File read/write/list with path traversal protection
│   │   └── tmux.ts           ← TMUX session list, capture, send-keys
│   └── tools/
│       ├── prompts.ts        ← vpc_push_prompt, vpc_pull_results, vpc_list_prompts
│       ├── sessions.ts       ← vpc_list_sessions, vpc_session_capture, vpc_send_to_session
│       ├── context.ts        ← vpc_sync_context, vpc_list_projects
│       ├── files.ts          ← vpc_read_file, vpc_write_file, vpc_list_dir
│       └── workflow.ts       ← vpc_dispatch_workflow, vpc_get_status
├── dist/                     ← Compiled output (gitignored)
├── .env                      ← Environment variables (gitignored)
├── .gitignore
├── server.log                ← Runtime log (gitignored)
├── vpc-sync.db               ← SQLite database (gitignored)
├── package.json
├── tsconfig.json
└── SETUP.md                  ← This file
```
