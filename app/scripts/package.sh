#!/bin/bash
set -euo pipefail
mkdir -p build
python3 scripts/source.py
npm run build
source scripts/macos-build.sh
source scripts/sparkle.sh
app="build/personal/$product.app"
if [[ -e "$app" || -L "$app" ]]; then
  echo "Preserve the previous candidate before rebuilding." >&2
  exit 1
fi
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp build/personal/Toptick-source.zip "$app/Contents/Resources/"
cp native/Info.plist "$app/Contents/Info.plist"
cp tests/personal-verify.js "$app/Contents/Resources/verify.js"
cp windows/calendar.cjs "$app/Contents/Resources/"
ditto dist "$app/Contents/Resources/Studio"
studio="$app/Contents/Resources/Studio"
mkdir "$studio/History" "$studio/Markets"
printf '%s\n' '{"personalHistory":true}' > "$studio/History/index.json"
printf '%s\n' '{}' > "$studio/Markets/index.json"
plutil -insert ToptickOptionalMarkets -json '[]' "$app/Contents/Info.plist"
cp "$icon" "$app/Contents/Resources/Replay.icns"
ditto "$sparkle/Sparkle.framework" "$app/Contents/Frameworks/Sparkle.framework"
cp "$sparkle/LICENSE" "$app/Contents/Resources/Sparkle-LICENSE.txt"
xcrun swiftc -target arm64-apple-macosx14.0 -parse-as-library -O \
  -F "$sparkle" -framework Sparkle -Xlinker -rpath -Xlinker '@executable_path/../Frameworks' \
  -o "$app/Contents/MacOS/MicroReplay" native/MacUpdates.swift \
  native/App.swift native/TradeMovie.swift native/TradeFiles.swift native/TapeReader.swift native/ReplayArchive.swift native/PineRunner.swift \
  native/PersonalCalendar.swift native/WeeklyBridge.swift native/WeeklyData.swift native/LSEClient.swift native/LSETickPage.swift native/LSETickStore.swift native/LSEMicro.swift native/LSETickBridge.swift
helper="$app/Contents/Helpers/PineWorker"
mkdir -p "$app/Contents/Helpers"
compile_swift_if_needed "$helper" native/PineWorker.swift
codesign --force --sign - --entitlements native/inherit.plist "$helper"
codesign --force --sign - --entitlements native/offline.plist "$app"
codesign --verify --deep --strict "$app"
