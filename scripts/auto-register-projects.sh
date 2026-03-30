#!/bin/bash
# auto-register-projects.sh
# Watches project directories for new subdirectories and auto-registers them
# with the vpc-sync-mcp-server context store.
#
# Usage:
#   VPC_SYNC_API_KEY=your-key ./scripts/auto-register-projects.sh
#
# Requires: inotify-tools (sudo apt-get install -y inotify-tools)

set -euo pipefail

API_KEY="${VPC_SYNC_API_KEY:?Set VPC_SYNC_API_KEY}"
PORT="${PORT:-3847}"
BASE_URL="http://127.0.0.1:${PORT}/mcp"

PROJECTS_DIR="${VPC_SYNC_PROJECTS_DIR:-$HOME/projects}"
HOME_DIR="$HOME"

SKIP_DIRS="projects|vpc-sync-mcp-server|snap|node_modules|dist|.cache|.local|.npm|.config"

register() {
  local project_id="$1"
  local source="$2"
  echo "$(date): Registering: $project_id ($source)"
  curl -s -X POST "$BASE_URL" \
    -H "Content-Type: application/json" \
    -H "Accept: application/json, text/event-stream" \
    -H "Authorization: Bearer $API_KEY" \
    -d "{
      \"jsonrpc\": \"2.0\",
      \"id\": 1,
      \"method\": \"tools/call\",
      \"params\": {
        \"name\": \"vpc_sync_context\",
        \"arguments\": {
          \"project_id\": \"$project_id\",
          \"direction\": \"push\",
          \"context\": {
            \"description\": \"Auto-registered from $source\"
          }
        }
      }
    }" > /dev/null 2>&1
}

echo "Watching for new projects in $PROJECTS_DIR and $HOME_DIR..."

inotifywait -m -e create --format '%w %f' \
  "$PROJECTS_DIR" \
  "$HOME_DIR" \
  | while read watchdir dirname; do
    full_path="${watchdir}${dirname}"
    [ -d "$full_path" ] || continue

    [[ "$dirname" == .* ]] && continue

    sleep 2

    if [ "$watchdir" = "$PROJECTS_DIR/" ]; then
      register "$dirname" "$full_path"
    else
      if echo "$dirname" | grep -qE "^($SKIP_DIRS)$"; then
        continue
      fi
      register "root-$dirname" "$full_path"
    fi
done
