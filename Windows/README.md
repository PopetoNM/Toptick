# Toptick for Windows

**[Download the Windows ZIP · 2.05 GB](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.7-preview.2/Toptick-Windows-x64.zip)**

Windows 10 or 11 · x64 · 3.2.7-preview.2

1. On your PC, use the download link above. Allow 7 GB free for the ZIP, extracted setup and installed app.
2. Open **File Explorer → Downloads**. Right-click **Toptick-Windows-x64.zip** and choose **Extract All → Extract**.
3. Close Toptick if it's running. In the extracted folder, [verify the file](#check-the-download) and double-click **Toptick-Setup.exe**. Windows may show the name as **Toptick-Setup**.
4. Choose **Install → Finish**. Open **Start → Toptick**.

If you see **Toptick-main.zip**, you downloaded the repository files. Select **Download the Windows ZIP** at the top of this page. No GitHub account or Git installation is needed.

[Direct Setup without a ZIP](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.7-preview.2/Toptick-3.2.7-preview.2-Setup-x64.exe) · [Release notes](https://github.com/PopetoNM/Toptick/releases/tag/windows-v3.2.7-preview.2) · [First replay](../README.md#try-a-replay)

## Check the download

SmartScreen may show an unknown publisher warning because this preview lacks an Authenticode certificate. Leave Windows protections enabled. Verify the [ZIP checksum](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.7-preview.2/Toptick-Windows-x64.zip.sha256) before opening Setup. In PowerShell, run

```powershell
Get-FileHash "$HOME\Downloads\Toptick-Windows-x64.zip"
```

Compare the result with the checksum linked above. Stop if it differs. Both downloads use the [same Windows installer](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.7-preview.2/Toptick-3.2.7-preview.2-Setup-x64.exe.sha256).

## Updates and local data

**Toptick → Automatic App Updates** is on by default. Checks run daily while open and catch up when you launch. A verified update downloads in the background. Quit normally after your session, give the installer time to finish, then reopen. Choose **Check for App Updates…** for an immediate check. The separate Update download is for Toptick itself.

For optional NQ ticks, open **Toptick → Market Data Updates… → Connect LSE**. Each tester needs their own [London Strategic Edge key](https://londonstrategicedge.com/data/). Tick downloads run weekly when connected and enabled. This derived feed supports individual prints and one-second replay. Direction is estimated. It has no exchange bid/ask or order book.

Reinstalling or uninstalling keeps your data in `%APPDATA%\Toptick\Replays`. Disconnect LSE first to remove the saved key. If reporting an issue, include the Windows version, preview number and steps to reproduce it. Keep keys, account details and private notes out of reports.

[Windows ZIP test](https://github.com/PopetoNM/Toptick/actions/runs/51353195478) · [Windows setup test](https://github.com/PopetoNM/Toptick/actions/runs/51347064322) · [Automatic update test](https://github.com/PopetoNM/Toptick/actions/runs/51347487448)
