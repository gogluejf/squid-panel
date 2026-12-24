#!/usr/bin/env bash
# Squid Panel launcher: runs the Vite dev server (UI, :5173) AND the
# spec WebSocket server (server/server.ts, :9377) as one systemd unit.
# If either process exits, the wrapper exits too so systemd can restart the unit.
set -u

# systemd does not source shell profiles, so resolve node explicitly:
# PATH first, then nvm's newest installed version, then ~/.local/bin.
if ! command -v node >/dev/null 2>&1; then
  # ~/.local/bin holds symlinks to the tarball install (see install notes);
  # nvm/mise layouts are fallbacks.
  for cand in "$HOME/.local/bin" "$HOME"/.nvm/versions/node/*/bin "$HOME"/.local/share/mise/installs/node/*/bin; do
    [ -x "$cand/node" ] && export PATH="$cand:$PATH" && break
  done
fi
command -v node >/dev/null 2>&1 || { echo "[run-both] node not found — install Node 24 LTS" >&2; exit 1; }
command -v npm  >/dev/null 2>&1 || { echo "[run-both] npm not found" >&2; exit 1; }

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