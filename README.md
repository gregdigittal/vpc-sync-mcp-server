# vpc-sync-mcp-server

An MCP (Model Context Protocol) server that keeps context synchronized between your **local Claude Desktop/Claude.ai** and **remote VPC instances** running Claude Code in TMUX sessions.

Draft prompts and do analysis locally, push them to your VPC for execution, and pull results back — all through Claude's native tool interface.

## Architecture

```
┌─────────────────────┐         ┌──────────────────────────────┐
│  LOCAL MACHINE       │         │  VPC (cloud server)          │
│                      │         │                              │
│  Claude Desktop      │◄──SSH──►│  vpc-sync-mcp-server         │
│  (MCP client)        │  tunnel │  (Streamable HTTP on :3847)  │
│                      │         │       │                      │
│  • Draft prompts     │         │       ├── TMUX session A     │
│  • Review results    │         │       │   └── Claude Code    │
│  • Analyze projects  │         │       ├── TMUX session B     │
│                      │         │       │   └── Claude Code    │
│                      │         │       └── Context Store      │
│                      │         │           (SQLite)            │
└─────────────────────┘         └──────────────────────────────┘
```

## Tools (14)

| Category | Tool | Description |
|---|---|---|
| **Prompts** | `vpc_push_prompt` | Push a prompt to the VPC context store |
| | `vpc_pull_results` | Pull execution results and logs back |
| | `vpc_list_prompts` | List/filter stored prompts |
| **TMUX** | `vpc_list_sessions` | List active TMUX sessions |
| | `vpc_session_capture` | Capture pane scrollback content |
| | `vpc_send_to_session` | Send text/commands to a TMUX pane |
| **Context** | `vpc_sync_context` | Push/pull structured project context |
| | `vpc_list_projects` | List registered projects |
| **Files** | `vpc_read_file` | Read files from VPC filesystem |
| | `vpc_write_file` | Write files to VPC filesystem |
| | `vpc_list_dir` | List directory contents |
| **Workflow** | `vpc_dispatch_workflow` | Multi-step: store prompt + write files + send to TMUX |
| | `vpc_get_status` | Holistic VPC status: sessions, prompts, disk, uptime |

## Prerequisites

- **VPC**: A Linux server (Ubuntu recommended) with Node.js 20+, tmux, and SSH access
- **Local**: Claude Desktop (macOS or Windows), npm/npx
- **Optional**: `inotify-tools` for auto-registration of new projects
- **Optional**: Claude Code installed on the VPC (`npm install -g @anthropic-ai/claude-code`)

## Quick Start

### 1. Install tmux on your VPC (if not already installed)

```bash
# Ubuntu/Debian
sudo apt-get update && sudo apt-get install -y tmux

# CentOS/RHEL
sudo yum install -y tmux

# Verify
tmux -V
```

### 2. Deploy the MCP server

```bash
git clone https://github.com/gregdigittal/vpc-sync-mcp-server.git
cd vpc-sync-mcp-server
npm install
npm run build

# Generate an API key
export VPC_SYNC_API_KEY=$(openssl rand -hex 32)
echo "Save this key: $VPC_SYNC_API_KEY"

# Run in a persistent tmux session
tmux new-session -d -s mcp-server \
  "VPC_SYNC_API_KEY=$VPC_SYNC_API_KEY \
   VPC_SYNC_BASE_DIR=$HOME \
   VPC_SYNC_DB_PATH=$HOME/vpc-sync.db \
   node dist/index.js"

# Verify
curl http://127.0.0.1:3847/health
```

### 3. Set up TMUX sessions for Claude Code

The MCP server manages Claude Code instances running in TMUX sessions. TMUX keeps sessions alive even when you disconnect from SSH, so your Claude Code instances keep running 24/7.

#### Create a Claude Code session for a project

```bash
# Create a named session for a project
tmux new-session -d -s my-project -c ~/projects/my-project

# Launch Claude Code inside it
tmux send-keys -t my-project 'claude' Enter
```

#### Create multiple project sessions at once

```bash
for project in webapp api-service data-pipeline; do
  tmux new-session -d -s "$project" -c ~/projects/"$project"
  tmux send-keys -t "$project" 'claude' Enter
  echo "Created session: $project"
done
```

#### Essential tmux commands

```bash
# List all sessions
tmux list-sessions

# Attach to a session (to see what Claude Code is doing)
tmux attach -t my-project

# Detach without killing the session: press Ctrl+B then D

# Kill a session when done
tmux kill-session -t my-project
```

> **Key concept**: When you detach from a tmux session or your SSH connection drops, the session keeps running in the background. Claude Code continues working. You can re-attach at any time, or use `vpc_session_capture` from your laptop to see what's happening without SSH-ing in.

#### Increase tmux scrollback buffer

By default tmux keeps 2000 lines of history. For Claude Code output you'll want more. Add to `~/.tmux.conf`:

```bash
cat >> ~/.tmux.conf << 'EOF'
set-option -g history-limit 50000
EOF

# Reload (applies to new sessions)
tmux source-file ~/.tmux.conf
```

#### Make sessions survive reboots

Create a startup script at `~/start-sessions.sh`:

```bash
#!/bin/bash
# start-sessions.sh — Recreate tmux sessions after reboot

API_KEY="YOUR_KEY_HERE"

# Start the MCP server
tmux new-session -d -s mcp-server \
  "VPC_SYNC_API_KEY=$API_KEY \
   VPC_SYNC_BASE_DIR=$HOME \
   VPC_SYNC_DB_PATH=$HOME/vpc-sync.db \
   node $HOME/vpc-sync-mcp-server/dist/index.js"

# Start the project watcher (requires inotify-tools)
tmux new-session -d -s project-watcher \
  "VPC_SYNC_API_KEY=$API_KEY $HOME/vpc-sync-mcp-server/scripts/auto-register-projects.sh"

# Start Claude Code sessions for active projects
for project in webapp api-service; do
  if [ -d "$HOME/projects/$project" ]; then
    tmux new-session -d -s "$project" -c "$HOME/projects/$project"
    # Uncomment to auto-launch Claude Code:
    # tmux send-keys -t "$project" 'claude' Enter
  fi
done

echo "All sessions started. Run 'tmux list-sessions' to verify."
```

```bash
chmod +x ~/start-sessions.sh
```

Add to crontab to run on boot:

```bash
crontab -e
# Add this line:
@reboot sleep 10 && /home/youruser/start-sessions.sh
```

Or use systemd for more reliable startup:

```bash
sudo tee /etc/systemd/system/vpc-sync-sessions.service << EOF
[Unit]
Description=VPC Sync TMUX Sessions
After=network.target

[Service]
Type=forking
User=youruser
ExecStart=/home/youruser/start-sessions.sh
RemainAfterExit=yes

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl enable vpc-sync-sessions
sudo systemctl start vpc-sync-sessions
```

### 4. Connect from your local machine

Open a terminal tab on your Mac/PC and create an SSH tunnel (leave it running):

```bash
ssh -L 3847:127.0.0.1:3847 user@your-vpc-ip -N
```

> The `-N` flag means "no remote command" — the terminal will appear stuck. This is normal. The tunnel is active as long as this tab stays open.

To make the tunnel persistent and auto-reconnecting:

```bash
# macOS
brew install autossh
autossh -M 0 -f -N -L 3847:127.0.0.1:3847 user@your-vpc-ip

# Linux
sudo apt-get install -y autossh
autossh -M 0 -f -N -L 3847:127.0.0.1:3847 user@your-vpc-ip
```

### 5. Configure Claude Desktop

Add to your Claude Desktop config file:

- **macOS**: `~/Library/Application Support/Claude/claude_desktop_config.json`
- **Windows**: `%APPDATA%\Claude\claude_desktop_config.json`

If you already have a config file with preferences, add the `mcpServers` block alongside your existing settings:

```json
{
  "mcpServers": {
    "vpc-sync": {
      "command": "npx",
      "args": [
        "mcp-remote",
        "http://localhost:3847/mcp",
        "--header",
        "Authorization: Bearer YOUR_API_KEY",
        "--allow-http"
      ]
    }
  }
}
```

Restart Claude Desktop. The 14 `vpc_*` tools will appear.

> **Important:** The `--allow-http` flag is mandatory. Without it, `mcp-remote` attempts OAuth Dynamic Client Registration (`POST /register`), which causes a 404 loop and silent tool call hangs — tools appear registered but all calls time out with no server-side logs.

### 6. Register your projects

```bash
# On the VPC — register all existing projects
VPC_SYNC_API_KEY=your-key ./scripts/register-all-projects.sh

# Auto-register new projects going forward (run in tmux)
sudo apt-get install -y inotify-tools  # if not installed
tmux new-session -d -s project-watcher \
  "VPC_SYNC_API_KEY=your-key ./scripts/auto-register-projects.sh"
```

> **Note:** All curl requests to the MCP server require three headers: `Content-Type: application/json`, `Accept: application/json, text/event-stream`, and `Authorization: Bearer KEY`. Missing `Accept` returns a `Not Acceptable` error.

## Configuration

| Environment Variable | Default | Description |
|---|---|---|
| `VPC_SYNC_API_KEY` | *(required)* | Bearer token for auth |
| `VPC_SYNC_BASE_DIR` | `$HOME` | Root directory for file operations |
| `VPC_SYNC_DB_PATH` | `./vpc-sync.db` | SQLite database path |
| `VPC_SYNC_PROJECTS_DIR` | `$HOME/projects` | Directory to watch for auto-registration |
| `PORT` | `3847` | HTTP server port |
| `BIND` | `127.0.0.1` | Bind address (keep localhost for SSH-only) |
| `TRANSPORT` | `http` | Transport: `http` or `stdio` |

## Workflows

### Start a new project from your laptop

1. Brainstorm requirements in Claude.ai
2. `vpc_sync_context` (push) → store project context on VPC
3. `vpc_push_prompt` → send implementation prompt
4. `vpc_dispatch_workflow` → write files + send to Claude Code session
5. `vpc_pull_results` → review what was built
6. `vpc_session_capture` → check live output

### Review an existing project

1. `vpc_list_projects` → see what's on VPC
2. `vpc_sync_context` (pull) → load context into local Claude
3. `vpc_read_file` → pull key files
4. Draft feedback locally
5. `vpc_push_prompt` → send review prompt
6. `vpc_dispatch_workflow` → have Claude Code act on it

### Monitor multiple sessions

1. `vpc_get_status` → overview of everything
2. `vpc_session_capture` → check each session
3. `vpc_pull_results` → grab completed work

## Security

- **Auth**: Bearer token via `Authorization` header
- **Bind**: Localhost only (`127.0.0.1`) — access via SSH tunnel
- **Path sanitization**: All file ops restricted to `VPC_SYNC_BASE_DIR`
- **TMUX sanitization**: Control characters stripped from `vpc_send_to_session`
- **Rate limiting**: 100 requests/minute per client
- **No OAuth**: Uses simple shared secret — server is never exposed to internet

## Troubleshooting

### Claude Desktop shows tools but calls time out

Check the `mcp-remote` log on your Mac:

```bash
tail -50 ~/Library/Logs/Claude/mcp-server-vpc-sync.log
```

Common causes: SSH tunnel dropped (restart it), server crashed (check `tmux attach -t mcp-server`), or API key mismatch between server and client config.

### SSH tunnel appears stuck

This is normal — the `-N` flag means "no remote command." The tunnel is working. Test with:

```bash
curl http://localhost:3847/health
```

### `Cannot POST /register` errors in logs

This means `mcp-remote` is trying OAuth discovery. Make sure `--allow-http` is in your Claude Desktop config args.

### Server won't start — port in use

```bash
lsof -i :3847    # Find what's using the port
PORT=3848 node dist/index.js   # Use a different port
```

### TMUX session died or Claude Code exited

```bash
# Check if session still exists
tmux list-sessions

# If gone, recreate it
tmux new-session -d -s my-project -c ~/projects/my-project
tmux send-keys -t my-project 'claude' Enter
```

## Development

```bash
npm install
npm run dev      # Run with tsx (auto-reload)
npm run build    # Compile TypeScript
npm start        # Run compiled JS
```

## License

MIT — see [LICENSE](LICENSE)
