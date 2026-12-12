#!/usr/bin/env bash
# Squid-OS Visual panel launcher: runs the Vite dev server (UI, :5173) AND the
# spec WebSocket server (server/server.ts, :9377) as one systemd unit.
# If either process exits, the wrapper exits too so systemd can restart the unit.
set -u

# nvm-managed node — systemd does not source shell profiles, so set PATH explicitly.
export PATH="/home/goglue/.nvm/versions/node/v24.12.0/bin:$PATH"

cd "$(dirname "$0")/.." || exit 1

npm run dev &
VITE_PID=$!

npm run server &
SERVER_PID=$!

cleanup() {
  kill "$VITE_PID" "$SERVER_PID" 2>/dev/null
  wait "$VITE_PID" "$SERVER_PID" 2>/dev/null
}
trap cleanup EXIT TERM INT

# Exit as soon as either child dies → Restart=on-failure kicks in.
wait -n
EXIT_CODE=$?
echo "[run-both] a server exited with code $EXIT_CODE; shutting down the other" >&2
exit "$EXIT_CODE"