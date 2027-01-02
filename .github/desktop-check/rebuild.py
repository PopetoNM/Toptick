"""Reproduce the verified Windows payload's file modes and times before packaging."""
import hashlib
import json
import os
from pathlib import Path

here = Path(__file__).resolve().parent
output = here.parents[1] / 'app/build/personal'
stage = output / 'Toptick-win32-x64'
expected = json.loads((here / 'expected.json').read_text())
metadata = json.loads((here / 'metadata.json').read_text())


def digest(path):
    h = hashlib.sha256()
    with path.open('rb') as raw:
        while chunk := raw.read(1024 * 1024):
            h.update(chunk)
    return h.hexdigest()


actual = {str(f.relative_to(stage)): digest(f) for f in stage.rglob('*') if f.is_file()}
if actual != expected['files'] or set(actual) != set(metadata):
    for name in sorted(set(actual) | set(expected['files'])):
        if actual.get(name) != expected['files'].get(name):
            print(name, actual.get(name), expected['files'].get(name))
    raise SystemExit('Rebuilt product differs from tested payload')
for name, (mode, mtime) in metadata.items():
    f = stage / name
    f.chmod(mode)
    os.utime(f, (mtime, mtime))
print('Verified', len(actual), 'Windows files')
