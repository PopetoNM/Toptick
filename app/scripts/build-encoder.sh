#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../windows/encoder"
if [[ ! -f ffmpeg.exe ]]; then
  grep -v '  ffmpeg.exe$' SHA256SUMS | shasum -a 256 -c -
  scratch=$(mktemp -d /tmp/toptick-encoder.XXXXXX)
  trap 'rm -rf "$scratch"' EXIT
  if [[ -n "${TOPTICK_TOOL_CACHE:-}" ]]; then
    mkdir "$scratch/downloads"
    cp "$TOPTICK_TOOL_CACHE"/*.tar.xz "$scratch/downloads/"
  fi
  bash source/build.sh "$scratch" windows
  path=("$scratch"/windows.*/ffmpeg/ffmpeg.exe)
  test "${#path[@]}" = 1
  echo "$(awk '$2 == "ffmpeg.exe" {print $1}' SHA256SUMS)  ${path[0]}" | shasum -a 256 -c -
  cp "${path[0]}" ffmpeg.exe
fi
shasum -a 256 -c SHA256SUMS
