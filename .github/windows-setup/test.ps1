param([string]$Version)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS -ne 'true') { throw 'Disposable runner required' }
$root = "$env:LOCALAPPDATA\Programs\Toptick"
$base = "$root\Current"
$app = "$base\Toptick.exe"
$manifest = "$base\resources\app\package.json"
$shortcut = "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Toptick.lnk"
$registration = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\Toptick'
$sessions = "$env:APPDATA\Toptick\Replays\sessions.json"
$updates = "$env:LOCALAPPDATA\Toptick\Updates"
$checks = "$updates\checks.json"
$download = Join-Path $env:USERPROFILE 'Downloads\Тест папка'
$installer = "$download\Toptick-Setup.exe"
$zip = 'Toptick-Portable-Windows-x64.zip'
if ((Test-Path $base) -or (Test-Path $sessions)) { throw 'Requires a clean runner' }
New-Item $download -ItemType Directory -Force | Out-Null
Copy-Item out/Toptick-Setup.exe $installer
$files = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String((Get-Content Toptick-Windows.json -Raw | ConvertFrom-Json).payload)) | ConvertFrom-Json
if ($files.version -ne $Version) { throw 'Unexpected feed' }
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class SetupUi {
    delegate bool Callback(IntPtr window, IntPtr param);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr window, Callback cb, IntPtr param);
    [DllImport("user32.dll")] static extern bool IsWindowEnabled(IntPtr window);
    [DllImport("user32.dll",CharSet=CharSet.Unicode)] static extern IntPtr SendMessage(IntPtr window, int msg, int size, StringBuilder text);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr window, int msg, IntPtr wp, IntPtr lp);
    public static string Click(IntPtr handle, string label) {
        string result = "";
        EnumChildWindows(handle, delegate(IntPtr child, IntPtr unused) {
            var sb = new StringBuilder(512);
            SendMessage(child, 0xD, sb.Capacity, sb);
            string value = sb.ToString();
            if (value == label && IsWindowEnabled(child)) {
                if (!PostMessage(child,0xF5,IntPtr.Zero,IntPtr.Zero)) throw new Exception("Click failed");
                result = "clicked";
                return false;
            }
            if (value != "") result += value+" ";
            return true;
        },IntPtr.Zero);
        return result;
    }
}
'@
function Await-Test($name,[scriptblock]$test,$seconds=90) {
    $end = (Get-Date).AddSeconds($seconds)
    while ((Get-Date) -lt $end) {
        if (& $test) { Write-Host "PASS $name"; return }
        Start-Sleep -Milliseconds 500
    }
    throw "Timeout $name"
}
function Click-Setup($label) {
    $script:lastStatus = ''
    Await-Test "Setup button $label" {
        $setup.Refresh()
        if ($setup.HasExited) { throw "Setup exited $($setup.ExitCode)" }
        if (!$setup.MainWindowHandle) { return $false }
        $status = [SetupUi]::Click($setup.MainWindowHandle, $label)
        if ($status -eq 'clicked') { return $true }
        if ($status -match 'Retry|stopped|error|exception') { throw $status }
        if ($status -ne $script:lastStatus) { Write-Host $status; $script:lastStatus = $status }
        return $false
    } 450
}
function Wait-Chart {
    Await-Test 'offline chart and saved replay' {
        $script:proc = Get-Process -Name Toptick -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -and $_.Path -eq $app -and $_.MainWindowTitle -like 'Toptick*Offline*' } | Select-Object -First 1
        $proc -and (Test-Path $sessions)
    }
}
function Close-Chart {
    $null = $proc.Handle
    if (!$proc.CloseMainWindow() -or !$proc.WaitForExit(60000) -or $proc.ExitCode -ne 0) { throw 'Normal exit failed' }
}
function Remove-TestInstall {
    $saved = (Get-FileHash $sessions).Hash
    $remove = Start-Process "$base\Uninstall.exe" -ArgumentList '/S' -Wait -PassThru
    Await-Test 'uninstall' { !(Test-Path $app) -and !(Test-Path $shortcut) -and !(Test-Path $registration) }
    if ($remove.ExitCode -or (Get-FileHash $sessions).Hash -ne $saved) { throw 'Uninstall changed session data' }
}
function Install-Test {
    $setup = Start-Process $installer -PassThru
    Click-Setup 'Install'
    Click-Setup 'Open Toptick'
    if (!$setup.WaitForExit(30000) -or $setup.ExitCode -ne 0) { throw 'Setup did not exit' }
    Wait-Chart
    Await-Test 'Automatic App Updates enabled and current' {
        if (!(Test-Path $checks)) { return $false }
        $cfg = Get-Content $checks -Raw | ConvertFrom-Json
        $cfg.automatic -and $cfg.version -eq $Version -and $cfg.next -gt ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() + 80000000)
    }
    if ((Get-ItemProperty $registration).DisplayVersion -ne $Version -or (New-Object -ComObject WScript.Shell).CreateShortcut($shortcut).TargetPath -ne $app) { throw 'Invalid Start or uninstall registration' }
    if ($testLock) {
        $setup = Start-Process $installer -PassThru
        Click-Setup 'Install'
        Await-Test 'running copy protected with a retry message' {
            $setup.Refresh()
            $text = [SetupUi]::Click($setup.MainWindowHandle, 'inspect-only')
            $text -match 'Close Toptick' -and $text -match 'Retry'
        } 25
        if (!$setup.CloseMainWindow() -or !$setup.WaitForExit(15000)) { throw 'Could not close the second installer' }
        if ($proc.HasExited -or !(Test-Path $app)) { throw 'Running app was replaced' }
    }
    Close-Chart
}
$testLock = !(Test-Path $zip)
if (Test-Path $zip) {
    Move-Item $zip $download
    Install-Test
    foreach ($row in Get-Content files.txt) {
        if ((Get-FileHash -LiteralPath (Join-Path $base $row.Substring(65))).Hash -ne $row.Substring(0,64)) { throw "File mismatch: $row" }
    }
    Write-Host 'PASS local ZIP install and all files against signed release'
    $saved = (Get-Content $sessions -Raw | ConvertFrom-Json).last
    Remove-TestInstall
    # Leave only the first 16 MiB to exercise interrupted downloads.
    New-Item $root -ItemType Directory -Force | Out-Null
    $partial = "$root\$Version.zip.part"
    Move-Item "$download\$zip" $partial
    $stream = [IO.File]::OpenWrite($partial)
    try { $stream.SetLength(16MB) } finally { $stream.Dispose() }
}
# Simulate an interrupted installation in a new disposable profile.
$testLock = $true
New-Item (Split-Path $manifest) -ItemType Directory -Force | Out-Null
Set-Content $manifest 'incomplete'
Install-Test
if ((Test-Path "$root\$Version.zip.part") -or (Test-Path "$root\Installing-*") -or (Test-Path "$root\BeforeSetup")) { throw 'Setup files left behind' }
$id = (Get-Content $sessions -Raw | ConvertFrom-Json).last
if (!$id -or ($saved -and $saved -ne $id)) { throw 'Reinstall did not restore replay' }
$original = (Get-FileHash $manifest).Hash
# Only change the version label on this disposable machine. The signed update and network requests are real.
$info = Get-Content $manifest -Raw | ConvertFrom-Json
$info.version = '0.0.0-preview.0'
$info | ConvertTo-Json | Set-Content $manifest -Encoding utf8NoBOM
Start-Process $shortcut
Wait-Chart
Await-Test 'signed background update' {
    (Test-Path "$updates\Toptick-Update.exe") -and (Get-Content $checks -Raw | ConvertFrom-Json).version -eq '0.0.0-preview.0'
} 300
if ((Get-FileHash "$updates\Toptick-Update.exe").Hash -ne $files.files.Update.sha256 -or (Get-FileHash $manifest).Hash -eq $original) { throw 'Wrong background update or premature install' }
Close-Chart
Await-Test 'verified update installed on exit' { (Test-Path $manifest) -and (Get-FileHash $manifest).Hash -eq $original } 180
foreach ($file in 'History.asar','Markets.asar') {
    if ((Get-FileHash "$base\resources\catalog\$file").Hash -ne $files.files.$file.sha256) { throw "History changed $file" }
}
Start-Process $shortcut
Wait-Chart
Await-Test 'new version and update cleanup' {
    !(Test-Path "$updates\Toptick-Update.exe") -and (Get-Content $checks -Raw | ConvertFrom-Json).version -eq $Version
}
Close-Chart
if ((Get-Content $sessions -Raw | ConvertFrom-Json).last -ne $id) { throw 'Lost replay' }

# Exercise the daily update path after an upgrade. Only the disposable
# profile's next check changes. Leave the Windows clock and feed untouched.
$installedHash = (Get-FileHash -LiteralPath $app).Hash
foreach ($day in 1..3) {
    $cfg = Get-Content -LiteralPath $checks -Raw | ConvertFrom-Json
    $cfg.next = 0
    $cfg | ConvertTo-Json | Set-Content -LiteralPath $checks -Encoding utf8NoBOM
    Start-Process $shortcut
    Wait-Chart
    Await-Test "daily check $day rescheduled without reinstalling" {
        $state = Get-Content -LiteralPath $checks -Raw | ConvertFrom-Json
        $state.version -eq $Version -and $state.next -gt ([DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() + 80000000)
    }
    Close-Chart
    if ((Get-FileHash -LiteralPath $app).Hash -ne $installedHash -or (Test-Path "$updates\Toptick-Update.exe")) { throw "App changed on day $day" }
    if ((New-Object -ComObject WScript.Shell).CreateShortcut($shortcut).TargetPath -ne $app) { throw "Broken shortcut on day $day" }
    if ((Get-Content $sessions -Raw | ConvertFrom-Json).last -ne $id) { throw "Lost replay on day $day" }
}
Write-Host 'PASS three due checks, normal exits and reopens preserved the executable, shortcut and replay'
Remove-TestInstall
Write-Host 'PASS installation, shortcuts, feed, update, both archives, restart, replay and uninstall'
