"""Build or verify the source supplied with every personal-history app."""
from pathlib import Path
import argparse
import hashlib
import json
import re
import zipfile

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'build/personal/Toptick-source.zip'
MANIFEST = 'SHA256SUMS'
DENY = {'.git', 'node_modules', 'build', 'dist', '.env', 'sessions.json', 'news-data.json',
        'initial.json', 'previous.json'}
PRIVATE = re.compile(rb'/Users/\w+/|/private[/]var/|-----BEGI[N] [^\n]*PRIVATE KEY-----|github_pat_[A-Za-z0-9_]{20}|gh[pousr]_[A-Za-z0-9]{28}|https?://[^/\s]+:[^/\s]+@')


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def source():
    manifest = (ROOT / MANIFEST).read_bytes()
    files = {MANIFEST: manifest}
    for line in manifest.decode().splitlines():
        digest, name = line.split('  ', 1)
        path = ROOT / name
        require(not Path(name).is_absolute() and '..' not in Path(name).parts and
                path.relative_to(ROOT).as_posix() == name and path.resolve() == path and
                name not in files and path.is_file(), 'Invalid source path ' + name)
        require(not DENY.intersection(Path(name).parts) or
                name.startswith('upstream/electron-ffmpeg/build/args/'), 'Private path ' + name)
        require(path.suffix.lower() not in {'.exe', '.dll', '.sqlite', '.log', '.db', '.pem',
                '.p12', '.pfx', '.mp4', '.asar', '.csv', '.dmg', '.env'}, 'Unexpected file ' + name)
        data = path.read_bytes()
        require(hashlib.sha256(data).hexdigest() == digest, 'Unreviewed change to ' + name)
        if not name.startswith('upstream/') and path.suffix not in {'.jpg','.png','.icns','.mp3','.gz','.xz'}:
            require(not PRIVATE.search(data), 'Possible private material in ' + name)
        files[name] = data
    # Packaging must never pick up unlisted imports, private data or another build.
    for folder in ('src', 'scripts', 'native', 'windows', 'media', 'brand', 'licenses', 'tests'):
        for p in (ROOT / folder).rglob('*'):
            name = p.relative_to(ROOT).as_posix()
            if 'node_modules' in p.parts or name == 'windows/encoder/ffmpeg.exe':
                continue
            if p.is_file() and p.name != '.DS_Store' and '__pycache__' not in p.parts:
                require(name in files, 'Unlisted build input ' + name)
    for name in ['LICENSE', 'NOTICE.md', 'licenses/CC-BY-4.0.txt', 'windows/portable/NOTICES.txt',
                 'media/REEL-NOTICES.md', 'upstream/SOURCES.md', 'upstream/pinets/LICENSE',
                 'windows/encoder/SHA256SUMS', 'scripts/source.py', 'dependencies.cdx.json']:
        require(name in files, 'Missing ' + name)
    for prefix in ('', 'windows/'):
        pkg = json.loads(files[prefix + 'package.json'])
        lock = json.loads(files[prefix + 'package-lock.json'])['packages']['']
        require(pkg['license'] == lock['license'] == 'AGPL-3.0-only', 'Check app license')
    # A refreshed top-level manifest alone must never suffice to remove
    # source or change terms of a linked or shipped component.
    for entry in files['windows/encoder/SHA256SUMS'].decode().splitlines():
        digest, member = entry.split('  ', 1)
        if member != 'ffmpeg.exe':
            data = files.get('windows/encoder/' + member)
            require(data and hashlib.sha256(data).hexdigest() == digest,
                    'Missing or changed encoder source or notice ' + member)
    for name in ['upstream/electron-ffmpeg/build/args/ffmpeg.gn',
                 'upstream/electron-ffmpeg/patches/ffmpeg/.patches',
                 'upstream/electron-ffmpeg/chromium-ffmpeg.tar.gz',
                 'upstream/pine-sources.json', 'windows/encoder/source/build.sh',
                 'windows/encoder/FFmpeg-LICENSE.txt', 'media/Car-Credits.txt']:
        require(name in files, 'Missing ' + name)
    patches = 'upstream/electron-ffmpeg/patches/ffmpeg/'
    for patch in files[patches + '.patches'].decode().splitlines():
        require(patches + patch in files, 'Missing playback patch ' + patch)
    for name, digest in json.loads(files['upstream/pine-sources.json'])['source_files'].items():
        if name.startswith('node_modules/'):
            data = files.get('upstream/parser-build/' + Path(name).name)
        else:
            data = files.get('upstream/pinets/' + name)
        require(data is not None and hashlib.sha256(data).hexdigest() == digest, 'Missing PineTS input ' + name)
    version = json.loads(files['package.json'])['version']
    require(json.loads(files['dependencies.cdx.json'])['metadata']['component']['version'] == version,
            'Dependency inventory version mismatch')
    require(json.loads(files['windows/package.json'])['version'].split('-')[0] == version,
            'Windows version mismatch')
    require(re.fullmatch(r'\d+\.\d+\.\d+',version), 'Invalid application version')
    return 'Toptick-' + version + '/', files


def verify(file, prefix, files):
    with zipfile.ZipFile(file) as z:
        require(z.namelist() == [prefix + k for k in sorted(files)], 'Source inventory mismatch')
        for k, expected in files.items():
            entry = z.getinfo(prefix + k)
            require(entry.file_size == len(expected) and z.read(entry) == expected, 'Source mismatch ' + k)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--verify', type=Path)
    args = parser.parse_args()
    prefix, files = source()
    if args.verify:
        verify(args.verify, prefix, files)
    else:
        OUT.parent.mkdir(parents=True, exist_ok=True)
        tmp = OUT.with_suffix('.partial')
        try:
            with zipfile.ZipFile(tmp, 'x') as z:
                for k, data in sorted(files.items()):
                    info = zipfile.ZipInfo(prefix + k, (2027, 1, 2, 0, 0, 0))
                    info.create_system = 3
                    info.external_attr = (0o100755 if k.endswith('.sh') else 0o100644) << 16
                    raw = k.endswith(('.jpg', '.png', '.mp3', '.icns', '.xz', '.gz'))
                    z.writestr(info, data, compress_type=zipfile.ZIP_STORED if raw else zipfile.ZIP_DEFLATED,
                               compresslevel=5)
            verify(tmp, prefix, files)
            tmp.replace(OUT)
        except FileExistsError:
            raise
        except Exception:
            tmp.unlink(missing_ok=True)
            raise
    print('Verified', len(files), 'source entries in', args.verify or OUT)


if __name__ == '__main__':
    main()
