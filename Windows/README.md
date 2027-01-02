# Toptick 3.2.47 for Windows

[Setup for x64](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.47-preview.1/Toptick-3.2.47-preview.1-Setup-x64.exe) · [Portable ZIP](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.47-preview.1/Toptick-Portable-Windows-x64.zip) · [SHA-256](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.47-preview.1/SHA256SUMS-Windows.txt) · [Application source](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.47-preview.1/Toptick-3.2.47-source.zip) · [Windows Opus source](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.47-preview.1/Toptick-3.2.47-Windows-Opus-source.zip)

Windows 10 or 11 x64, preview 1. These packages have no Authenticode signature. Windows may show a publisher warning. Compare the output of `Get-FileHash -Algorithm SHA256 <path-to-download>` with the matching entry in the checksum list. Keep Windows security protections enabled.

## Choose a package

Windows Setup and Update now retry the folder swap when Windows briefly locks the installation directory after Toptick closes.

- **Setup** installs for your account. Open **Toptick Personal** from Start. App update checks start off. The separate Update executable is for the installed updater.
- **Portable** is a complete standalone ZIP. Extract **all** files to a permanent writable folder, then open **Toptick.exe** there. To update manually, close the app and extract the next ZIP into a new folder. Keep the old copy until the new one opens.
- Both use `%APPDATA%\Toptick Personal` for the same Windows account. Close one before opening the other. Back up this folder with the app closed. Choose **Practice offline** for generated candles or [connect your personal data](../app/README.md#use).

MP4 export uses Media Foundation. Some Windows encoders omit color tags, so players may display slightly different colors. On Windows N, add the **Media Feature Pack** under Optional features. For backgrounds, try WebM with VP8 or VP9 and Opus if an imported MP4 will not play.

## If Toptick disappears after closing

1. **Setup** — press **Win+R** and enter `%LOCALAPPDATA%\Programs\Toptick Personal\Current\Toptick.exe`. If it opens, pin the working app again. If the file is missing, back up your profile before running Setup again.
2. **Portable** — confirm the entire extracted folder is still present. Running from a ZIP or a temporary folder can leave a broken shortcut. Extract a fresh copy in a new permanent folder.
3. **Missing file** — check **Windows Security → Virus & threat protection → Protection history** and cleanup settings. Leave security protection on. Record the affected filename and time. If Windows flagged a file, report it before retrying.

[Report](../CONTRIBUTING.md) your version, installation type, time of last successful launch, missing filename and any TT code. Leave your session files and personal information out of public reports.

## Automatic updates and recovery

Setup uses the [signed Windows feed](../personal/Toptick-Windows.json). The [Portable receipt](../personal/Toptick-Portable.json) is provided for the optional [launcher source](../app/windows/portable/). The standalone ZIP runs without a launcher and updates manually. App updates and market downloads are independent.

**Older editions** have retired download channels. Keep your older app, `%APPDATA%\Toptick\Replays` and any original data. For an older Setup shortcut check `%LOCALAPPDATA%\Programs\Toptick\Current\Toptick.exe`. Keep the old `Toptick-Portable.exe` and `Toptick Portable Files` together. Existing replays may need the original market archive.

[Restore older sessions](../docs/Replay.md#restore-an-older-replay) with the optional read-only `ReplayArchive` folder in the Personal profile. Keep the original data and backups. [Reconnect London Strategic Edge](../docs/Replay.md#reconnect-london-strategic-edge) to download new data.

[All downloads](../README.md#download) · [Help](../docs/Help.md) · [Review a trade](../README.md#review-a-trade)
