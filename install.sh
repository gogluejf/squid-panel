#!/usr/bin/env bash
# squid-panel setup — user-space only, no sudo.
#   1. Install Node 24 LTS (tarball into ~/.local/share/nodejs, symlinked
#      into ~/.local/bin) if `node` is missing.
#   2. npm ci
#   3. Symlink the squid-panel-show CLI into ~/.local/bin (on PATH).
#   4. Deploy squid-panel.service, enable + start.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
NODE_VER="v24.24.0"
NODE_DIR="$HOME/.local/share/nodejs"
info() { echo "  ✔ $*"; }
die()  { echo "✘ $*" >&2; exit 1; }

if ! command -v node >/dev/null 2>&1 && ! [ -x "$HOME/.local/bin/node" ]; then
    info "Installing Node $NODE_VER (user-space tarball)..."
    mkdir -p "$NODE_DIR"
    curl -fsSL --max-time 300 "https://nodejs.org/dist/$NODE_VER/node-$NODE_VER-linux-x64.tar.xz" \
        -o "$NODE_DIR/node.tar.xz" || die "node download failed"
    tar -xf "$NODE_DIR/node.tar.xz" -C "$NODE_DIR" && rm -f "$NODE_DIR/node.tar.xz"
    ln -sfn "$NODE_DIR/node-$NODE_VER-linux-x64" "$NODE_DIR/current"
    mkdir -p "$HOME/.local/bin"
    for b in node npm npx corepack; do
        ln -sfn "$NODE_DIR/current/bin/$b" "$HOME/.local/bin/$b"
    done
    info "Node $(node --version) installed"
else
    info "Node $(node --version || $HOME/.local/bin/node --version) already present"
fi
export PATH="$HOME/.local/bin:$PATH"

cd "$SCRIPT_DIR"
info "Installing dependencies (npm ci)..."
npm ci --no-audit --no-fund

# Put the CLI on PATH so skills/tools call bare `squid-panel-show`.
mkdir -p "$HOME/.local/bin"
ln -sfn "$SCRIPT_DIR/cli/squid-panel-show" "$HOME/.local/bin/squid-panel-show"
info "squid-panel-show -> $SCRIPT_DIR/cli/squid-panel-show"

install -Dm644 "$SCRIPT_DIR/squid-panel.service" "$HOME/.config/systemd/user/squid-panel.service"
systemctl --user daemon-reload
systemctl --user enable --now squid-panel.service
info "squid-panel up: UI http://localhost:5173  spec http://localhost:9377"
