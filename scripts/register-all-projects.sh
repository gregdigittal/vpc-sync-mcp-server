#!/bin/bash
# register-all-projects.sh
# Scans project directories and registers all existing projects with the
# vpc-sync-mcp-server context store. Run once on initial setup.
#
# Usage:
#   VPC_SYNC_API_KEY=your-key ./scripts/register-all-projects.sh

set -euo pipefail

API_KEY="${VPC_SYNC_API_KEY:?Set VPC_SYNC_API_KEY}"
PORT="${PORT:-3847}"
BASE_URL="http://127.0.0.1:${PORT}/mcp"

PROJECTS_DIR="${VPC_SYNC_PROJECTS_DIR:-$HOME/projects}"
SKIP_DIRS="projects|vpc-sync-mcp-server|snap|node_modules|dist|.cache|.local|.npm|.config"

register_project() {
  local project_id="$1"
  local source_path="$2"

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
            \"description\": \"Auto-registered from $source_path\"
          }
        }
      }
    }" > /dev/null 2>&1

  echo "Registered: $project_id ($source_path)"
}

echo "=== Scanning $PROJECTS_DIR ==="
if [ -d "$PROJECTS_DIR" ]; then
  for dir in "$PROJECTS_DIR"/*/; do
    [ -d "$dir" ] && register_project "$(basename "$dir")" "$dir"
  done
fi

echo ""
echo "=== Scanning $HOME (root projects) ==="
for dir in "$HOME"/*/; do
  dirname="$(basename "$dir")"
  [[ "$dirname" == .* ]] && continue
  echo "$dirname" | grep -qE "^($SKIP_DIRS)$" && continue
  [ -d "$dir" ] && register_project "root-$dirname" "$dir"
done

echo ""
echo "=== Done ==="
