param([string]$Version, [string]$ZipHash)
$ErrorActionPreference = 'Stop'
if ($Version -cnotmatch '^\d+\.\d+\.\d+-preview\.\d+$' -or $ZipHash -notmatch '^[a-f0-9]{64}$') { throw 'Invalid build inputs' }
$base = "$env:LOCALAPPDATA\Programs\Toptick\Current"
if (Test-Path $base) { throw 'Build on a disposable Windows runner only' }
$release = "https://github.com/PopetoNM/Toptick/releases/download/windows-v$Version"
$env:BUILD_VERSION = $Version
@'
const fs = require('node:fs')
const { createPublicKey, verify } = require('node:crypto')
const { payload, signature } = JSON.parse(fs.readFileSync('Toptick-Windows.json'))
const x = Buffer.from('HXMeR2w9GvySUeqWokXLykVVkMIylMm108rAuW1DLj8=', 'base64').toString('base64url')
const key = createPublicKey({ format: 'jwk', key: { kty: 'OKP', crv: 'Ed25519', x } })
const raw = Buffer.from(payload, 'base64')
if (!verify(null, raw, key, Buffer.from(signature, 'base64'))) throw Error('Invalid manifest')
const info = JSON.parse(raw)
if (info.version !== process.env.BUILD_VERSION || info.channel !== 'Toptick.Windows.x64.v1') throw Error('Wrong release')
fs.writeFileSync('verified.json', JSON.stringify(info.files))
'@ | node -
if ($LASTEXITCODE) { throw 'Invalid signed feed' }
$files = Get-Content verified.json -Raw | ConvertFrom-Json
curl.exe -fsSL --retry 3 "$release/Toptick-$Version-Setup-x64.exe" -o Offline.exe
if ($LASTEXITCODE -or (Get-FileHash Offline.exe).Hash -ne $files.Setup.sha256) { throw 'Unexpected installer' }
$install = Start-Process .\Offline.exe -ArgumentList '/S' -Wait -PassThru
if ($install.ExitCode) { throw 'Could not extract signed feed payload' }
$target = Join-Path $PWD 'out'
New-Item $target -ItemType Directory | Out-Null
$size = 0L
$rows = foreach ($file in (Get-ChildItem $base -Recurse -File -Force | Sort-Object FullName)) {
    $relative = [IO.Path]::GetRelativePath($base,$file.FullName).Replace('\','/')
    if ($relative -eq 'Uninstall.exe') { continue }
    if ($relative -notmatch '^[a-zA-Z0-9._ /-]+$') { throw 'Unexpected filename' }
    $size += $file.Length
    (Get-FileHash -LiteralPath $file.FullName).Hash + ' ' + $relative
}
if ($rows.Count -lt 100) { throw 'Incomplete installation' }
$rows | Set-Content files.txt -Encoding ascii
Copy-Item "$base\Uninstall.exe" uninstaller.bin
Add-Type -AssemblyName System.Drawing
$icon = [System.Drawing.Icon]::ExtractAssociatedIcon("$base\Toptick.exe")
$stream = [IO.File]::Create("$PWD\Toptick.ico")
try { $icon.Save($stream) } finally { $stream.Dispose(); $icon.Dispose() }
$remove = Start-Process "$base\Uninstall.exe" -ArgumentList '/S' -Wait -PassThru
if ($remove.ExitCode -or (Test-Path "$base\Toptick.exe")) { throw 'Could not remove reference installation' }
$zipName = 'Toptick-Portable-Windows-x64.zip'
curl.exe -fsSL --retry 3 "$release/$zipName" -o $zipName
if ($LASTEXITCODE -or (Get-FileHash $zipName).Hash -ne $ZipHash) { throw 'Portable ZIP verification failed' }
$numeric = $Version.Replace('-preview.', '.')
@"
[assembly: System.Reflection.AssemblyFileVersion("$numeric")]
[assembly: System.Reflection.AssemblyInformationalVersion("$Version")]
internal static class Release {
    public const string Version = "$Version";
    public const string Numeric = "$numeric";
    public const long Bytes = $((Get-Item $zipName).Length)L;
    public const long Unpacked = ${size}L;
    public const string Sha256 = "$($ZipHash.ToUpperInvariant())";
}
"@ | Set-Content Release.cs -Encoding ascii
$compiler = "$env:WINDIR\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
# Exercise the identical downloader on loopback. Only the test process registers
# mock WebRequest routes. The separate test binary stays outside the artifact.
& $compiler /nologo /target:exe /platform:x64 /optimize+ /codepage:65001 /out:DownloadTests.exe '/resource:files.txt,files' /reference:System.IO.Compression.dll /reference:Microsoft.CSharp.dll .github\windows-setup\Installer.cs .github\windows-setup\DownloadTests.cs
if ($LASTEXITCODE) { throw 'Download regression test compilation failed' }
& .\DownloadTests.exe
if ($LASTEXITCODE) { throw 'Download regression tests failed' }
& $compiler /nologo /target:winexe /platform:x64 /optimize+ /codepage:65001 /out:out\Toptick-Setup.exe /win32icon:Toptick.ico /win32manifest:.github\windows-setup\Setup.manifest /resource:files.txt,files /resource:uninstaller.bin,uninstaller /reference:System.IO.Compression.dll /reference:System.Windows.Forms.dll /reference:System.Drawing.dll /reference:Microsoft.CSharp.dll Release.cs .github\windows-setup\Installer.cs .github\windows-setup\Setup.cs
if ($LASTEXITCODE) { throw 'Installer compilation failed' }
$hash = (Get-FileHash out\Toptick-Setup.exe).Hash.ToLowerInvariant()
"$hash  Toptick-Setup.exe" | Set-Content out\Toptick-Setup.exe.sha256 -Encoding ascii
Write-Host "Built Toptick-Setup.exe $hash, $($rows.Count) verified files ($size bytes)"
