#!/bin/sh
set -eu

umask 077

if [ "$(id -u)" = "0" ]; then
  install -d -o node -g node -m 0700 \
    "$HOME" \
    "$HOME/.xiaohongshu-cli" \
    "$XDG_CONFIG_HOME" \
    "$GENERATED_COVERS_DIR"
  exec gosu node node /app/server/lzcServer.mjs
fi

mkdir -p "$HOME/.xiaohongshu-cli" "$XDG_CONFIG_HOME" "$GENERATED_COVERS_DIR"
chmod 0700 "$HOME" "$HOME/.xiaohongshu-cli" "$XDG_CONFIG_HOME" "$GENERATED_COVERS_DIR"

exec node /app/server/lzcServer.mjs
