#!/usr/bin/env bash
# Runs Focus Browser inside WSL (Ubuntu) so it can be tested on a Windows PC
# where Smart App Control blocks the unsigned Windows build. The app window
# appears on the Windows desktop through WSLg.
#
# Usage, from a WSL (Ubuntu) terminal:
#   bash /mnt/c/src/focus-browser/scripts/wsl-run.sh          # sync, install if needed, start
#   bash /mnt/c/src/focus-browser/scripts/wsl-run.sh --e2e    # run the end-to-end self-test instead
#
# What it does:
#   1. Installs Node.js 24 (NodeSource) and the libraries Electron needs, once.
#   2. Copies the project from the Windows folder into the Linux home folder
#      (~/focus-browser). node_modules can't be shared: Windows and Linux need
#      different Electron binaries, and building on /mnt/c is very slow.
#   3. Installs npm packages, sets up Electron's sandbox helper (keeps the
#      Chromium sandbox ON; it must be root-owned to work), builds and starts.
#
# Not covered under Linux: the Windows installer, taskbar icon and
# Windows-style notifications. Everything else is the same code.
set -euo pipefail

SRC="${FOCUS_SRC:-/mnt/c/src/focus-browser}"
DEST="$HOME/focus-browser"

if [ ! -d "$SRC" ]; then
  echo "Can't find the project at $SRC. Set FOCUS_SRC to its /mnt/c/... path." >&2
  exit 1
fi

# 1. System packages (only the first time).
if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 24 ]; then
  echo "==> Installing Node.js 24 (needs your Linux password)"
  sudo apt-get update
  sudo apt-get install -y ca-certificates curl gnupg
  curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi
if [ ! -f "$HOME/.focus-browser-deps" ]; then
  echo "==> Installing libraries Electron needs (needs your Linux password)"
  sudo apt-get update
  # Ubuntu 24.04 renamed libasound2 to libasound2t64; install whichever exists.
  ALSA=libasound2t64; apt-cache show libasound2t64 >/dev/null 2>&1 || ALSA=libasound2
  sudo apt-get install -y rsync libnss3 libatk1.0-0 libatk-bridge2.0-0 libcups2 libdrm2 libgtk-3-0 \
    libgbm1 "$ALSA" libxss1 libxshmfence1 libxkbcommon0 libsecret-1-0 xdg-utils \
    fonts-dejavu fonts-noto-color-emoji
  touch "$HOME/.focus-browser-deps"
fi

# 2. Copy the project (code and the local domain database; not Windows build output).
echo "==> Syncing $SRC -> $DEST"
mkdir -p "$DEST"
rsync -a --delete \
  --exclude node_modules --exclude dist --exclude release --exclude out --exclude .git --exclude .claude \
  "$SRC/" "$DEST/"
cd "$DEST"

# 3. Packages, Electron sandbox helper, build.
if [ ! -d node_modules ] || [ package-lock.json -nt node_modules ]; then
  echo "==> Installing npm packages"
  npm ci --no-audit --no-fund
  node node_modules/electron/install.js
fi
SANDBOX=node_modules/electron/dist/chrome-sandbox
if [ "$(stat -c '%U %a' "$SANDBOX")" != "root 4755" ]; then
  echo "==> Setting up Electron's sandbox helper (needs your Linux password)"
  sudo chown root:root "$SANDBOX"
  sudo chmod 4755 "$SANDBOX"
fi

if [ "${1:-}" = "--e2e" ]; then
  echo "==> Running the end-to-end self-test"
  npm run e2e
else
  echo "==> Building and starting Focus Browser (close its window to stop)"
  npm start
fi
