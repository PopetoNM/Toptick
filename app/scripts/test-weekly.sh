#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ $# != 0 ]]; then
  echo "Usage: scripts/test-weekly.sh (offline fixtures only)" >&2
  exit 2
fi
temp="$(mktemp -d "${TMPDIR:-/tmp}/toptick-weekly.XXXXXXXX")"
trap 'rm -rf "$temp"' EXIT
options=(-swift-version 5 -parse-as-library -target arm64-apple-macosx14.0 -O -warnings-as-errors)
sources=(native/LSEClient.swift native/LSETickPage.swift native/PersonalCalendar.swift native/WeeklyData.swift)
for suite in WeeklyDataTests WeeklyMarketTests; do
  xcrun swiftc "${options[@]}" "${sources[@]}" "tests/$suite.swift" -o "$temp/$suite"
  "$temp/$suite" "$temp/$suite-cache"
done
