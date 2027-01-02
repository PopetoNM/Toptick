"""Pack the verified offline Windows tree with both personal index files stored as is."""
from pathlib import Path
from hashlib import sha256
import subprocess, zipfile, stat

here = Path(__file__).resolve().parent
subprocess.run(['node', 'verify.mjs', '--personal-history'], cwd=here, check=True)
stage = here.parent / 'build/personal/Toptick-win32-x64'
dest = stage.parent / 'Toptick-Portable-Windows-x64.zip'
temporary = dest.with_suffix('.partial')
digests = {}
def checksum(f):
    h = sha256()
    for block in iter(lambda: f.read(1024 * 1024), b''):
        h.update(block)
    return h.hexdigest()
with zipfile.ZipFile(temporary, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=3, allowZip64=False) as archive:
    for source in sorted(stage.rglob('*')):
        if source.is_symlink():
            raise ValueError(source)
        if source.is_dir():
            continue
        name = source.relative_to(stage).as_posix()
        if not source.is_file() or any(p.startswith('.') for p in Path(name).parts):
            raise ValueError(name)
        with source.open('rb') as f:
            digests[name] = checksum(f)
        style = zipfile.ZIP_STORED if name.endswith('.asar') else zipfile.ZIP_DEFLATED
        archive.write(source, name, compress_type=style)
with zipfile.ZipFile(temporary) as archive:
    if list(digests) != archive.namelist():
        raise ValueError('Portable layout changed')
    for member in archive.infolist():
        with archive.open(member) as f:
            if checksum(f) != digests[member.filename] or not stat.S_ISREG(member.external_attr >> 16):
                raise ValueError(member.filename)
    if {m.filename for m in archive.infolist() if m.compress_type == zipfile.ZIP_STORED} != {'resources/catalog/History.asar', 'resources/catalog/Markets.asar'}:
        raise ValueError('Unexpected stored archives')
with temporary.open('rb') as f:
    digest = checksum(f)
temporary.replace(dest)
Path(str(dest) + '.sha256').write_text(digest + '  ' + dest.name + '\n')
print('PASS', len(digests), 'verified Windows portable files', digest)
