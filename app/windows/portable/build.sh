#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
out="$(cd ../.. && pwd)/build/windows-portable"
mkdir -p "$out"
cp NOTICES.txt "$out/Toptick-Portable-NOTICES.txt"
icon="$PWD/../../build/windows-test/Toptick.ico"
scratch="$(mktemp -d "$out/launcher.XXXXXXXX")"
trap 'rm -rf "$scratch"' EXIT
cp -- *.go go.mod go.sum NOTICES.txt "$scratch/"
cd "$scratch"
cp "$out/Toptick-Portable.json" initial.json
go test ./...
go tool go-winres simply --arch amd64 --manifest gui --icon "$icon" \
  --product-name "Toptick Portable" --original-filename Toptick-Portable.exe \
  --file-description "Toptick Portable for Windows" --product-version 1.0.0.0 --file-version 1.0.0.0
export GOOS=windows GOARCH=amd64 CGO_ENABLED=0
go vet ./...
go build -trimpath -ldflags '-s -w -H windowsgui' -o "$out/Toptick-Portable.exe" .
# A separate test binary reports the initial version as older on the disposable
# Windows machine. Downloads, both signatures and the app are unmodified.
if [[ "${1-}" == --acceptance ]]; then
  python3 - "$out" <<'PY'
import json,sys,pathlib
out=pathlib.Path(sys.argv[1]).resolve()
source=pathlib.Path("manager.go").resolve()
s=source.read_text()
needle="return r, err == nil && hasApp(dir, r.Version)"
assert s.count(needle)==1
test=s.replace(needle, 'if present(filepath.Join(dir, "test-previous-version")) {r.number=0}\n\t'+needle)
(out/"fixture.go").write_text(test)
(out/"overlay.json").write_text(json.dumps({"Replace":{str(source):str(out/"fixture.go")}}))
PY
  go build -overlay="$out/overlay.json" -trimpath -ldflags '-s -w -H windowsgui' -o "$out/Acceptance.exe" .
  (cd "$out"; shasum -a 256 Acceptance.exe)
fi
(cd "$out"; shasum -a 256 Toptick-Portable.exe | tee Toptick-Portable.exe.sha256)
