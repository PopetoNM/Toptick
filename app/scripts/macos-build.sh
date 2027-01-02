# Sourced by the macOS packaging scripts from the project root.
product="$(plutil -extract CFBundleName raw native/Info.plist)"
app="build/$product.app"
setup="build/Install $product.app"
icon="brand/Replay.icns"

# Keep the compilation inputs and the incremental rebuild checks in sync.
compile_swift_if_needed() {
  local output="$1" input
  shift
  for input in scripts/macos-build.sh "$@"; do
    if [[ ! -f "$input" || ! -x "$output" || "$input" -nt "$output" ]]; then
      xcrun swiftc -target arm64-apple-macosx14.0 -parse-as-library -O "$@" -o "$output"
      return
    fi
  done
}
