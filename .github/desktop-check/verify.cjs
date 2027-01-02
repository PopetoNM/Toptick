// Run the release candidate in a fresh Windows QA account. No provider key required.
// --inspect checks payloads. --preflight also checks the media test imports offline.
const fs = require('node:fs')
const { createHash } = require('node:crypto')
const { dirname, isAbsolute, join, resolve } = require('node:path')
const { spawnSync } = require('node:child_process')
const os = require('node:os')
const assert = require('node:assert/strict')
const root = resolve(process.argv[2])
assert([undefined, '--inspect', '--preflight'].includes(process.argv[3]), 'Unknown test mode')
const inspect = Boolean(process.argv[3])
const windows = process.platform === 'win32'
const prefix = 'Toptick-3.2.47-preview.1-'
const expected = require('./expected.json')
function hash(path) {
  const fd = fs.openSync(path, 'r')
  const h = createHash('sha256')
  const chunk = Buffer.alloc(1048576)
  try {
    let len
    while ((len = fs.readSync(fd, chunk, 0, chunk.length, null))) h.update(chunk.subarray(0, len))
    return h.digest('hex')
  } finally {
    fs.closeSync(fd)
  }
}
function exec(program, args = [], options = {}) {
  const res = spawnSync(program, args, {
    encoding: 'utf8',
    timeout: 120000,
    windowsHide: true,
    ...options,
  })
  if (res.error) throw res.error
  if (res.status !== 0)
    throw new Error(program + ' failed ' + res.status + ' ' + res.stdout + ' ' + res.stderr)
  return res.stdout
}
const tar = windows ? join(process.env.SystemRoot, 'System32', 'tar.exe') : '/usr/bin/tar'
function prepareMediaTests(dir, tmp) {
  const source = join(tmp, 'source')
  fs.mkdirSync(source)
  exec(tar, ['-xf', join(dir, 'resources', 'app', 'Toptick-source.zip'), '-C', source])
  const tree = join(source, 'Toptick-3.2.47')
  // The stereo fixtures import trade-reel.js, which also loads chart dependencies.
  const npm = windows
    ? [join(dirname(process.execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js')]
    : []
  exec(
    windows ? process.execPath : 'npm',
    [
      ...npm,
      'ci',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      '--omit=dev',
      ...(inspect ? ['--offline'] : []),
    ],
    { cwd: tree },
  )
  exec(
    process.execPath,
    [
      '--input-type=module',
      '-e',
      "import { musicWav } from './src/trade-reel.js'; if (typeof musicWav !== 'function') process.exit(1)",
    ],
    { cwd: tree },
  )
  console.log('PASS locked package install and stereo fixture imports from embedded source')
  return tree
}
function verifyStage(dir, installed = false) {
  const actual = fs
    .readdirSync(dir, { recursive: true })
    .map((s) => s.replaceAll('\\', '/'))
    .filter((s) => !fs.lstatSync(join(dir, s)).isDirectory())
  const files = Object.keys(expected.files)
  assert.deepEqual(actual.sort(), [...files, ...(installed ? ['Uninstall.exe'] : [])].sort())
  for (const name of files) {
    const file = join(dir, name)
    assert(fs.lstatSync(file).isFile())
    assert.equal(hash(file), expected.files[name], name)
  }
  console.log('PASS', files.length, 'files, including embedded source, licenses and media')
}
function executable(base) {
  return join(base, 'Toptick.exe')
}
function launch(appDir) {
  // The host creates this file only after the trusted page completes startup.
  const path = executable(appDir)
  const command = `
    $ErrorActionPreference = 'Stop'
    $env:TOPTICK_PORTABLE_START='1'
    $p=Start-Process -FilePath $env:TT_QA_PATH -PassThru
    $flag=Join-Path (Split-Path $env:TT_QA_PATH) ("ready-"+$p.Id)
    try {
      $until=[datetime]::UtcNow.AddSeconds(50)
      $stable = [IntPtr]::Zero
      $null = $p.Handle
      while($true) {
        $p.Refresh()
        if ($p.HasExited) {throw "App exited before close request: $($p.ExitCode)"}
        if ([datetime]::UtcNow -gt $until) {throw 'App did not signal startup with a closable window'}
        # The renderer can signal readiness before Windows selects the final main window.
        $hwnd = $p.MainWindowHandle
        if ((Test-Path -LiteralPath $flag) -and $hwnd -ne [IntPtr]::Zero -and $hwnd -eq $stable) {
          if ($p.CloseMainWindow()) {break}
        }
        $stable = $hwnd
        Start-Sleep -Milliseconds 250
      }
      if(!$p.WaitForExit(25000)) {throw 'Normal exit timed out after accepted close'}
      if($p.ExitCode -ne 0) {throw "App exit code $($p.ExitCode)"}
      # Include the renderers in the clean-exit check before starting another copy or installer.
      $until=[datetime]::UtcNow.AddSeconds(15)
      while(Get-Process -Name Toptick -ErrorAction SilentlyContinue | Where-Object { $_.Path -eq $env:TT_QA_PATH }) {
        if ([datetime]::UtcNow -gt $until) {throw 'A Toptick process remained after exit'}
        Start-Sleep -Milliseconds 150
      }
    } finally {
      if(!$p.HasExited) { $p.Kill() }
      if(Test-Path -LiteralPath $flag){Remove-Item -LiteralPath $flag}
    }`
  exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
    env: { ...process.env, TT_QA_PATH: path },
  })
  console.log('PASS startup, renderer confirmation and clean exit')
}
const names = ['Setup-x64.exe', 'Update-x64.exe', 'Portable-Windows-x64.zip'].map((n) => prefix + n)
for (const name of names) assert.equal(hash(join(root, name)), expected.artifacts[name])
const tmp = fs.mkdtempSync(join(os.tmpdir(), 'tt-check-'))
try {
  const portable = join(tmp, 'Portable')
  fs.mkdirSync(portable)
  exec(tar, ['-xf', join(root, names[2]), '-C', portable])
  verifyStage(portable)
  if (process.argv[3] === '--preflight') prepareMediaTests(portable, tmp)
  if (!inspect) {
    assert(
      windows && process.arch === 'x64' && process.env.TOPTICK_DISPOSABLE_QA === '1',
      'Fresh disposable Windows x64 account required',
    )
    const local = process.env.LOCALAPPDATA
    const dir = join(local, 'Programs', 'Toptick Personal')
    const appdata = join(process.env.APPDATA, 'Toptick Personal')
    for (const p of [dir, appdata, join(local, 'Toptick Personal')])
      assert(!fs.existsSync(p), 'Existing installation or profile, aborting')
    for (const key of ['TOPTICK_TEST_FFMPEG', 'TOPTICK_FFPROBE']) {
      const path = process.env[key]
      assert(path && isAbsolute(path) && fs.statSync(path).isFile(), key + ' required')
    }
    const tree = prepareMediaTests(portable, tmp)
    const helper = join(portable, 'resources', 'tools', 'ffmpeg.exe')
    const encoders = exec(helper, ['-hide_banner', '-encoders'])
    assert.match(encoders, /\bh264_mf\b/)
    assert.match(encoders, /\baac_mf\b/)
    assert.doesNotMatch(encoders, /libx264/)
    const installed = join(dir, 'Current')
    launch(portable)
    launch(portable)
    const marker = join(appdata, 'Replays', 'preserve-test.txt')
    fs.mkdirSync(dirname(marker), { recursive: true })
    fs.writeFileSync(marker, 'keep', { flag: 'wx' })
    // Upgrade an actual previous installation before checking a same-version reinstall.
    const previous = join(root, 'Toptick-3.2.46-preview.1-Setup-x64.exe')
    assert.equal(hash(previous), '9057639cde2cf5006f5fc36ce4e075a9910a33ebb6606be8c0403f395f951391')
    exec(previous, ['/S'])
    launch(installed)
    assert.equal(fs.readFileSync(marker, 'utf8'), 'keep')
    // Try a repair immediately after the app closes. Check for the installed
    // app and the profile even on an installer error, then fail that run.
    // Hold the installed directory open without FILE_SHARE_DELETE. This
    // models a transient Windows lock even after every app process has exited.
    function verifyBriefLock(file) {
      const command = String.raw`
        $ErrorActionPreference = 'Stop'
        Add-Type -TypeDefinition @'
using System.Runtime.InteropServices;
using Microsoft.Win32.SafeHandles;
public static class DirectoryLock {
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
  public static extern SafeFileHandle CreateFile(
    string path, uint access, uint share, System.IntPtr security,
    uint mode, uint flags, System.IntPtr template);
}
'@
        $current = $env:TT_QA_CURRENT
        $root = Split-Path -Parent $current
        $incoming = Join-Path $root 'Incoming\Uninstall.exe'
        $previous = Join-Path $root 'Previous'
        $app = Join-Path $current 'Toptick.exe'
        $persistent = $env:TT_QA_LOCK -eq 'persistent'
        if ((Test-Path -LiteralPath $incoming) -or ((Test-Path -LiteralPath $previous) -ne $persistent)) {
          throw 'Unexpected installation layout before repair'
        }
        $handle = [DirectoryLock]::CreateFile($current, 2147483648, 3,
          [IntPtr]::Zero, 3, 0x02000000, [IntPtr]::Zero)
        if ($handle.IsInvalid) { throw 'Could not hold installation directory open' }
        $p = $null
        try {
          $p = Start-Process -FilePath $env:TT_QA_SETUP -ArgumentList '/S' -PassThru
          $null = $p.Handle
          $until = [datetime]::UtcNow.AddSeconds(60)
          while (!(Test-Path -LiteralPath $incoming) -or (Test-Path -LiteralPath $previous)) {
            if ($p.HasExited) { throw "Setup exited before swap with $($p.ExitCode)" }
            if ([datetime]::UtcNow -gt $until) { throw 'Setup did not reach the swap' }
            Start-Sleep -Milliseconds 50
          }
          if ($persistent) {
            if (!$p.WaitForExit(45000)) { throw 'Setup did not bound the retry time' }
            if ($p.ExitCode -ne 113) { throw "Unexpected backup result $($p.ExitCode)" }
          } else {
            Start-Sleep -Milliseconds 1200
            if ($p.HasExited) { throw "Setup exited with $($p.ExitCode) during brief lock" }
          }
          if (!(Test-Path -LiteralPath $app)) { throw 'Lost current installation' }
        } finally {
          $handle.Dispose()
          if ($null -ne $p -and !$p.WaitForExit(45000)) {
            throw 'Setup stalled after release of directory lock'
          }
        }
        if (!$persistent -and $p.ExitCode -ne 0) { throw "Setup repair failed with $($p.ExitCode)" }
      `
      for (const lock of ['persistent', 'brief']) {
        exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', command], {
          env: { ...process.env, TT_QA_CURRENT: installed, TT_QA_SETUP: file, TT_QA_LOCK: lock },
        })
        assert.equal(fs.readFileSync(marker, 'utf8'), 'keep')
        assert.equal(fs.existsSync(join(dir, 'Incoming')), false)
        if (lock === 'persistent') {
          verifyStage(installed, true)
          console.log('PASS repair timed out safely on a persistent lock with the profile intact')
        }
      }
      assert(fs.existsSync(join(dir, 'Previous', 'Toptick.exe')))
      console.log('PASS repair waited for a directory lock and preserved the profile and fallback')
    }
    const sequence = [names[1], names[0], names[1]]
    if (process.env.TOPTICK_REPEAT_INSTALL === '1') {
      for (let i = 0; i < 3; i++) sequence.push(names[0], names[1])
    }
    for (const [i, name] of sequence.entries()) {
      console.log('Installing', i + 1, name)
      try {
        if (i === 1) verifyBriefLock(join(root, name))
        else exec(join(root, name), ['/S'])
      } catch (error) {
        console.log(
          'Profile preserved',
          fs.existsSync(marker) && fs.readFileSync(marker, 'utf8') === 'keep',
        )
        for (const slot of ['Incoming', 'Previous', 'Current']) {
          const folder = join(dir, slot)
          if (!fs.existsSync(folder)) {
            console.log(slot, 'absent')
            continue
          }
          const files = fs.readdirSync(folder, { recursive: true })
          console.log(
            slot,
            files.length,
            'entries',
            'app',
            fs.existsSync(executable(folder)),
            'uninstaller',
            fs.existsSync(join(folder, 'Uninstall.exe')),
          )
          if (slot === 'Current' && i > 0) verifyStage(folder, true)
        }
        throw error
      }
      verifyStage(installed, true)
      const shortcut = join(
        process.env.APPDATA,
        'Microsoft',
        'Windows',
        'Start Menu',
        'Programs',
        'Toptick Personal.lnk',
      )
      const destination = exec(
        'powershell.exe',
        [
          '-NoProfile',
          '-NonInteractive',
          '-Command',
          '(New-Object -ComObject WScript.Shell).CreateShortcut($env:TT_QA_LINK).TargetPath',
        ],
        { env: { ...process.env, TT_QA_LINK: shortcut } },
      ).trim()
      assert.equal(destination.toLowerCase(), executable(installed).toLowerCase())
      launch(installed)
      launch(installed)
      assert.equal(fs.readFileSync(marker, 'utf8'), 'keep')
    }
    console.log('PASS 3.2.46 to 3.2.47, repeated launches and reinstall. Testing Media Foundation')
    const report = exec(
      process.execPath,
      ['--test', '--test-concurrency=1', require('./inspect-video.cjs')(tree)],
      {
        cwd: tree,
        timeout: 480000,
        env: { ...process.env, TOPTICK_MOVIE_MATRIX: '1', TOPTICK_FFMPEG: helper },
      },
    )
    assert.match(report, /(?:#|ℹ) pass 22/)
    assert.match(report, /(?:#|ℹ) skipped 0/)
    console.log(report)
    console.log('PASS measured Windows Media Foundation matrix')
    // NSIS starts a temporary uninstaller so it can also remove its own file.
    // Wait for that process to finish, including the last shortcut and directory.
    exec(join(installed, 'Uninstall.exe'), ['/S'])
    const link = join(
      process.env.APPDATA,
      'Microsoft',
      'Windows',
      'Start Menu',
      'Programs',
      'Toptick Personal.lnk',
    )
    const deadline = Date.now() + 60000
    while ((fs.existsSync(dir) || fs.existsSync(link)) && Date.now() < deadline)
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 250)
    assert(!fs.existsSync(executable(installed)))
    assert(!fs.existsSync(link))
    assert(!fs.existsSync(executable(join(dir, 'Previous'))))
    assert(!fs.existsSync(dir), 'Installation folder still present')
    assert.equal(fs.readFileSync(marker, 'utf8'), 'keep')
    console.log('PASS Setup, Update, Portable and uninstall preserved the profile marker')
  } else console.log('PASS inspection only. No Windows execution.')
} finally {
  fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 3 })
}
