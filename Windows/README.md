# Install Toptick on Windows

**Windows 10 or 11 · x64 · 3.2.24-preview.1** · Keep 5 GB free for Setup or Portable.

| Download | Best for | First download |
| --- | --- | --- |
| **[Toptick-Setup.exe](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Setup.exe)** | Most users. Adds a Start menu shortcut. | 170 KB |
| **[Toptick-Portable.exe](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Portable.exe)** | Keeping the app in a writable folder | 7.8 MB |
| **[Toptick-Windows-Starters.zip](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Windows-Starters.zip)** | Both starters together. Use **Extract All** first. | 3.4 MB |

The starters fetch about 2 GB on first use. Both editions use the same local sessions for your Windows account. [Verify your file](#check-the-download) · [Offline options](#offline-installation) · [Release notes](https://github.com/PopetoNM/Toptick/releases/tag/windows-v3.2.24-preview.1)

## Install with automatic updates

1. Close Toptick. Download **Toptick-Setup.exe** above and [verify it](#check-the-download).
2. Open **File Explorer → Downloads** and double-click **Toptick-Setup.exe**. With extensions hidden it appears as **Toptick-Setup**, type **Application**.
3. Choose **Install**. Keep the starter in the same folder until installation finishes.
4. Choose **Open Toptick**. Next time, open **Start → Toptick**. [Try your first replay](../README.md#try-a-replay).

## If Toptick disappears after closing

1. **Installed with Setup** — press **Win+R** and enter `%LOCALAPPDATA%\Programs\Toptick\Current\Toptick.exe`. If it opens, unpin the broken shortcut and pin the running app again. Setup only creates a Start menu entry by default.
2. **Portable** — keep `Toptick-Portable.exe` and `Toptick Portable Files` together in a permanent writable folder, outside temporary folders and Downloads. If moving them, close the app first and move both together. Start from the launcher each time.
3. **If a file is missing** — check **Windows Security → Virus & threat protection → Protection history** and your cleanup settings. Leave security protection on. Record the affected filename and time. If Windows flagged a file, report it before retrying.
4. **Before repairing**, copy `%APPDATA%\Toptick\Replays` to a safe location with Toptick closed. Keep `Current` and `Previous` in place. If there is no security alert, run the [verified Setup](#check-the-download) again or reopen the verified Portable launcher.

If the problem repeats, [report](../CONTRIBUTING.md) the version, installation type, time of the last successful launch, missing filename and any TT code. Leave your session files and personal information out of public reports.

## If Setup fails

| What you see | What to do |
| --- | --- |
| A large ZIP or EXE stops halfway in the browser | Choose the 170 KB Setup above. If you need a ZIP, download the small starters ZIP and choose **Extract All → Toptick-Setup.exe**. |
| Setup stops during the 2 GB download | Check the connection and free space. Setup retries automatically. Choose **Retry** or reopen the same starter in the same folder to reuse the partial download. |
| A folder named `Toptick-main` | GitHub’s **Code → Download ZIP** gives you repository files. Choose a starter from the table above. |
| You cannot find the download | In Edge or Chrome, press **Ctrl+J**, then choose **Show in folder**. |
| The Start menu shortcut fails | Press **Win+R**, enter `%LOCALAPPDATA%\Programs\Toptick\Current\Toptick.exe` and press **Enter**. |

For a TT code, see [update troubleshooting](../docs/Help.md#update-error-codes). If the issue continues, [report the stage, code and filename](../CONTRIBUTING.md).

## Portable with automatic updates

1. Save **Toptick-Portable.exe** in a permanent writable folder outside Downloads. [Verify the launcher](#check-the-download).
2. Double-click it to download Toptick. If you already have the full portable ZIP from this release, place it beside the launcher first to reuse it offline.
3. Keep **Toptick Portable Files** beside the launcher. Always open **Toptick-Portable.exe**. Opening an extracted **Toptick.exe** directly starts that copy and skips launcher updates.

Hold **Shift** while opening the launcher for update options. **Yes** enables updates and checks now. **No** disables them. **Cancel** keeps your preference. To replace an old launcher, close Toptick and replace only the launcher beside the existing folder.

## Check the download

This Windows preview lacks an Authenticode certificate. SmartScreen may show an unknown publisher warning. Leave Windows protections enabled. Download only from the official release, then compare the SHA-256 value in PowerShell with the matching checksum below. Stop if the values differ.

```powershell
Get-FileHash -Algorithm SHA256 "$HOME\Downloads\Toptick-Setup.exe"
```

Change the filename in the command if you chose a different download.

| Starter checksums | Full download checksums |
| --- | --- |
| [Setup](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Setup.exe.sha256) | [Offline installer](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-3.2.24-preview.1-Setup-x64.exe.sha256) |
| [Portable launcher](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Portable.exe.sha256) | [Full portable ZIP](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Portable-Windows-x64.zip.sha256) |
| [Small starter ZIP](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Windows-Starters.zip.sha256) | [Offline Setup ZIP](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Windows-x64.zip.sha256) |

## Offline installation

These files are about 2 GB each. Download one to a connected computer, verify the checksum and transfer it to your Windows PC. Use the small starters above if large downloads are unreliable.

- **[Offline Setup EXE](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-3.2.24-preview.1-Setup-x64.exe)**. Close Toptick, run the installer and open **Start → Toptick**.
- **[Offline Setup ZIP](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Windows-x64.zip)**. Allow 7 GB free. Choose **Extract All**, open the extracted folder and run **Toptick-Setup.exe → Install → Finish**.

## Full portable ZIP with manual updates (about 2 GB)

[Download the portable ZIP](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Portable-Windows-x64.zip) and verify it. Choose **Extract All**, open the extracted folder and run **Toptick.exe**. Keep all extracted files together. For manual upgrades, extract the new ZIP into a fresh folder.

## Automatic updates and recovery

The installed edition checks daily while open and catches up on launch. Use **Toptick → Automatic App Updates** to change the setting or **Check for App Updates…** to check immediately. When the verified download finishes, quit normally, let the installer finish and reopen. The separate **Update** asset is for the updater.

## Updates and local data

Reinstalling or uninstalling keeps your replays and journal in `%APPDATA%\Toptick\Replays`. Disconnect LSE first if you want to remove its saved key. [Market data settings and limits](../docs/Replay.md#market-data-and-order-flow) are separate from app updates.

## Drawings and post-exit replay

In **Journal**, compare the entry and exit, edit drawings and replay later candles. [View a sample trade](../README.md#review-a-trade).

## Windows verification

[Installed upgrade](https://github.com/PopetoNM/Toptick/actions/runs/52305965039) · [Portable upgrade](https://github.com/PopetoNM/Toptick/actions/runs/52305943523) · [Public launcher](https://github.com/PopetoNM/Toptick/actions/runs/52306921428) · [Public Setup](https://github.com/PopetoNM/Toptick/actions/runs/52305982718) · [Offline wizard](https://github.com/PopetoNM/Toptick/actions/runs/52305979336) · [Setup ZIP](https://github.com/PopetoNM/Toptick/actions/runs/52305973958) · [Portable ZIP](https://github.com/PopetoNM/Toptick/actions/runs/52305378431)
