#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
temp="$(mktemp -d "${TMPDIR:-/tmp}/toptick-ticks.XXXXXXXX")"
trap 'rm -rf "$temp"' EXIT
options=(-swift-version 5 -parse-as-library -target arm64-apple-macosx14.0 -O -warnings-as-errors)
xcrun swiftc "${options[@]}" native/LSEClient.swift tests/LSEClientTests.swift -o "$temp/check-client"
"$temp/check-client"
xcrun swiftc "${options[@]}" native/LSEClient.swift native/LSETickPage.swift native/LSETickStore.swift tests/LSETickTests.swift -o "$temp/check-store"
"$temp/check-store" "$temp/cache"
xcrun swiftc "${options[@]}" native/LSEClient.swift native/LSETickPage.swift native/LSEMicro.swift tests/LSEMicroTests.swift -o "$temp/check-micros"
"$temp/check-micros" "$temp/micro-cache"
if [[ "${1:-}" = --fixture ]]; then
  "$temp/check-store" "$HOME/Library/Containers/local.plamen.Toptick.personal/Data/Library/Application Support/Micro Replay Tick QA/Weekly/LSE-NASDAQ100" --fixture
fi
