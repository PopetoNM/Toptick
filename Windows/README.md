# Toptick for Windows

**[Download Windows Setup (.exe)](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.7-preview.2/Toptick-3.2.7-preview.2-Setup-x64.exe)** · [Portable ZIP (no installation)](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.7-preview.2/Toptick-Portable-Windows-x64.zip)

Windows 10 or 11 · x64 · 3.2.7-preview.2 · about 2.1 GB per download

## Install directly

1. On your PC, select **Download Windows Setup (.exe)** above. Allow 5 GB of free space.
2. Open **File Explorer → Downloads**. Find `Toptick-3.2.7-preview.2-Setup-x64.exe`. Windows may hide the `.exe` extension. Look for **Application** in the **Type** column.
3. [Check the file](#check-the-download), close Toptick if it is running, then double-click the installer.
4. Choose **Install → Finish**. Open **Start → Toptick**.

## If Setup fails

If installation finished but the shortcut fails, press **Win+R**, paste `%LOCALAPPDATA%\Programs\Toptick\Current\Toptick.exe` and press **Enter**.

To open Toptick without Setup, close any running copy and allow 5 GB of free space.

1. [Download the portable ZIP](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.7-preview.2/Toptick-Portable-Windows-x64.zip) and [check the download](#check-the-download).
2. In **Downloads**, right-click `Toptick-Portable-Windows-x64.zip` and choose **Extract All → Extract**.
3. Open **Downloads → Toptick-Portable-Windows-x64 → Toptick.exe**. Windows may show **Toptick** with type **Application**.

Keep the extracted files together. Opening the app inside the ZIP or moving the EXE alone can cause missing-file errors. There is no Setup file in this ZIP. It shares your Windows sessions and weekly data checks. For a new portable version, extract the new ZIP into a fresh folder.

## Already have the [Setup ZIP](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.7-preview.2/Toptick-Windows-x64.zip)?

1. Open **File Explorer → Downloads** and find `Toptick-Windows-x64.zip`. Allow 7 GB of free space.
2. Right-click it and choose **Extract All → Extract**. Keep the default destination.
3. Open **Downloads → Toptick-Windows-x64 → Toptick-Setup.exe**. It may appear as **Toptick-Setup** with type **Application**. Choose **Install → Finish**.
4. Open **Start → Toptick**.

**If you see `Toptick-main.zip` or a folder with `Mac`, `Windows` and `README.md`**, you have the repository files. There is no installer inside. Use [Windows Setup (.exe)](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.7-preview.2/Toptick-3.2.7-preview.2-Setup-x64.exe) above.

If you saved the download somewhere else, press **Ctrl+J** in Chrome or Edge and choose **Show in folder** beside the download.

## Check the download

This preview lacks an Authenticode certificate, so SmartScreen may show an unknown publisher warning. Leave Windows protections enabled. In PowerShell, run the command for your download and compare the result with the linked checksum. Stop if it differs.

**[Installer SHA-256](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.7-preview.2/Toptick-3.2.7-preview.2-Setup-x64.exe.sha256)**

```powershell
Get-FileHash "$HOME\Downloads\Toptick-3.2.7-preview.2-Setup-x64.exe"
```

**[Setup ZIP SHA-256](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.7-preview.2/Toptick-Windows-x64.zip.sha256)**

```powershell
Get-FileHash "$HOME\Downloads\Toptick-Windows-x64.zip"
```

**[Portable ZIP SHA-256](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.7-preview.2/Toptick-Portable-Windows-x64.zip.sha256)**

```powershell
Get-FileHash "$HOME\Downloads\Toptick-Portable-Windows-x64.zip"
```

[Release notes](https://github.com/PopetoNM/Toptick/releases/tag/windows-v3.2.7-preview.2) · [First replay](../README.md#try-a-replay)

## Updates and local data

The installed app has **Toptick → Automatic App Updates** on by default. It checks daily while open and catches up on launch. A verified update downloads in the background. Quit normally after your session, give the installer time to finish, then reopen. Choose **Check for App Updates…** for an immediate check. The separate Update download is for Toptick itself.

Portable app updates are manual. Both versions check weekly for delayed NQ minutes and completed USD news when enabled.

For optional NQ ticks, open **Toptick → Market Data Updates… → Connect LSE**. Each tester needs their own [London Strategic Edge key](https://londonstrategicedge.com/data/). Tick downloads run weekly when connected and enabled. This derived feed supports individual prints and one-second replay. Direction is estimated. It has no exchange bid/ask or order book.

Reinstalling or uninstalling keeps your data in `%APPDATA%\Toptick\Replays`. Disconnect LSE first to remove the saved key. If reporting an issue, include the Windows version, preview number and steps to reproduce it. Keep keys, account details and private notes out of reports.

[Portable test](https://github.com/PopetoNM/Toptick/actions/runs/51362350289) · [Interactive Setup test](https://github.com/PopetoNM/Toptick/actions/runs/51361141768) · [Setup ZIP test](https://github.com/PopetoNM/Toptick/actions/runs/51353195478) · [Windows setup test](https://github.com/PopetoNM/Toptick/actions/runs/51347064322) · [Automatic update test](https://github.com/PopetoNM/Toptick/actions/runs/51347487448)
