# Backlog — VPC Sync MCP Server

## Session persistence across restarts
Persist the SQLite context store state so that prompts and results survive server restarts. Currently in-flight context may be lost if the process crashes.

## Multi-VPC routing
Support routing prompts to multiple VPC instances by name or tag, rather than assuming a single VPC target. Useful when running parallel Claude Code agents across different servers.

## Prompt queue with priority
Add a priority queue for pushed prompts so urgent tasks can jump ahead of batch operations. Include a `vpc_list_queue` tool to inspect pending prompts.

## Result streaming
Stream partial results back to the local client as they become available from TMUX sessions, rather than waiting for full completion. Improves feedback loop for long-running tasks.

## SSH tunnel health monitoring
Add health checks for the SSH tunnel connection and auto-reconnect on drop. Surface tunnel status through a `vpc_health` MCP tool.
