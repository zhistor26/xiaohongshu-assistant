#!/bin/sh
set -eu

url="https://developer.lazycat.cloud/lazycat-injects/lzc-file-chooser-inject.js"
expected="f0cc087e00505308cdf826e9adbef8edf043da2d6430f4be5a6edc5ea98c9637"
target="lzc/content/lazycat-injects/lzc-file-chooser-inject.js"
temporary="${target}.tmp"

mkdir -p "$(dirname "$target")"
curl -fsSL --max-time 60 "$url" -o "$temporary"
actual="$(sha256sum "$temporary" | awk '{print $1}')"
if [ "$actual" != "$expected" ]; then
  rm -f "$temporary"
  echo "LazyCat file chooser checksum mismatch" >&2
  exit 1
fi

mv "$temporary" "$target"
