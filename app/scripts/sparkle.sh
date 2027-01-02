#!/bin/bash
# Called by the Mac package and feed scripts. Fetch a specific upstream distribution.
set -euo pipefail
sparkle="build/Sparkle-2.11.0"
if [[ ! -x "$sparkle/bin/sign_update" ]]; then
  temp="$(mktemp -d build/sparkle.XXXXXX)"
  trap 'rm -rf "$temp"' EXIT
  curl -fsSL --retry 2 -o "$temp/Sparkle.tar.xz" 'https://github.com/sparkle-project/Sparkle/releases/download/2.11.0/Sparkle-2.11.0.tar.xz'
  echo "34940e60a4f8a0b1c3bcbb8a6ecc15a0708b55d0b667e9a3bfc732df354bb89e  $temp/Sparkle.tar.xz" | shasum -a 256 -c -
  mkdir "$temp/dist"
  tar xf "$temp/Sparkle.tar.xz" -C "$temp/dist" Sparkle.framework bin LICENSE
  mv "$temp/dist" "$sparkle"
fi
codesign --verify --deep --strict "$sparkle/Sparkle.framework"
