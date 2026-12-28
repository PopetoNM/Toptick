# Toptick help

[Mac installation](../Mac/README.md) · [Windows installation](../Windows/README.md) · [Replay guide](Replay.md)

## Download problems

- **A browser download stopped halfway on Windows.** Use [Windows Setup](../Windows/README.md#install-with-automatic-updates). It downloads the large files in parts and resumes interrupted transfers. Keep the starter in its original folder and choose **Retry**.
- **There is no installer inside the ZIP.** If the folder is called `Toptick-main`, you downloaded the repository. Use the [app downloads](../README.md). If you have the full portable ZIP, extract the whole folder and open **Toptick.exe**.
- **macOS cannot verify the developer.** Check the [Mac download and signature instructions](../Mac/README.md#if-macos-cannot-verify-the-developer) before opening the app.
- **A checksum differs.** Stop, delete that download and get the file and its matching checksum again from the same official release. Leave system protections enabled.

## Update error codes

| Code | Next step |
| --- | --- |
| TT-101 | Check the internet connection and retry. |
| TT-102 | Verification failed. Retry with a fresh download from the official release. |
| TT-103 | Free at least 5 GB of disk space. |
| TT-104 | Check that Toptick can write to its update folder. |
| TT-105 | Quit all copies of Toptick, then retry. |
| TT-106 | Check the system requirements and use a writable installation folder. On Mac, install in Applications before launching. |
| TT-107 | Reopen Toptick and check for updates again. |

After an app update downloads, quit Toptick normally and let installation finish before reopening it. On Windows Portable, always start from **Toptick-Portable.exe**. Market data updates run separately.

## A chart or session looks different

- **No NQ dates appear.** Use **Market Data Updates…** to download the delayed NQ feed. Choose the bundled **MNQ + MES** feed to practice offline.
- **The replay stops early.** Check **End date** and the evaluation status in the trophy panel. A weekend end date can stop at the previous available session.
- **A session is missing.** Check **Sessions → Deleted** and confirm you are using the same operating system account. Keep your saved data in place while troubleshooting.

## Report a problem

[Open a bug report](https://github.com/PopetoNM/Toptick/issues/new?template=bug.yml) or use **#bug-reports** in the Toptick Discord. Include the platform, app version, steps, expected result and actual result. For replay issues, add the instrument, timeframe, date and time zone. Share the TT code or download filename if relevant. Remove private notes, keys and account details from screenshots.
