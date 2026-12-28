# <img src="docs/images/toptick.png" width="36" alt=""> Toptick

Replay a trading day, practice entries and exits, then review each decision on the chart. Toptick runs on Mac and Windows. Your sessions, drawings and journal stay on your computer.

| Download | Requirements | Guide |
| --- | --- | --- |
| **[Windows Setup](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Setup.exe)** · Recommended | Windows 10 or 11, x64 | [Install or resume a download](Windows/README.md) |
| **[Windows Portable](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Portable.exe)** | Windows 10 or 11, x64 | [Keep the app in one folder](Windows/README.md#portable-with-automatic-updates) |
| **[Mac DMG](https://github.com/PopetoNM/Toptick/releases/download/v3.2.24/Toptick-3.2.24.dmg)** · 1.83 GB | Apple silicon, macOS 14 or newer | [Install and verify on Mac](Mac/README.md) |

Keep **5 GB free**. Both Windows starters download about 2 GB on first use. If your browser stops halfway, get the [small starter ZIP](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Windows-Starters.zip), choose **Extract All** and run **Toptick-Setup.exe**. GitHub’s **Code → Download ZIP** contains the repository files only.

[First replay](#try-a-replay) · [Trade journal](#review-a-trade) · [Chart tools](docs/Replay.md) · [Troubleshooting](docs/Help.md) · [All releases](https://github.com/PopetoNM/Toptick/releases)

![Toptick replay with a one-minute MNQ chart, a long position drawing, replay controls and the evaluation panel](docs/images/replay.png)

*The examples use a simulated account and generated candles. Toptick sends no orders to a broker.*

## Try a replay

1. Click the Toptick logo to open **Sessions**. Select **New session** (or **New challenge** in Prop mode), then **Classic**. Choose **Prop challenge** for a profit target and drawdown limit.
2. Select **MNQ + MES · 1 minute**. For a first run, try **December 7, 2026 at 09:29 New York time**, just before the cash open. This bundled history is synthetic and works offline.
3. Choose **Start session** for Classic or **Start challenge** for Prop. With the chart focused, press **Space** to play or pause and **→** to advance one bar. Type `5m` and press **Enter** to change the interval.
4. Pause, select **Buy** or **Sell**, and check the quantity and order type. Confirm in the ticket to place a simulated trade. Use **×** on the position line to close it.

<details>
<summary>See the session setup</summary>

![Classic session setup showing the market, replay date and time, optional end date, balance, size and fees](docs/images/session.png)

</details>

## Review a trade

Open **Journal → Taken**, then select a trade. Switch between **Entry** and **Exit**, grade the setup and write down what you would change. **Jump to trade** opens the chart at your entry while your main replay stays paused.

![Journal review of the example trade, showing entry, exit, risk, fees, grade and notes](docs/images/journal.png)

## New in 3.2.24 for Mac and Windows

- **Original** shows the drawings saved with the trade. **Latest** includes your later edits.
- **After exit** lets you replay the candles you have already seen. Your recorded exit and P&L stay fixed.
- Draw directly in the journal or in **Jump to trade**. Your edits sync to the session chart.

## Learn more

- [Compare markets, add indicators and practice with order flow](docs/Replay.md)
- [Review skipped setups and make a trade video](docs/Replay.md#review-a-skipped-setup)
- [Fix installation and update errors](docs/Help.md)
- [Report a problem or suggest a feature](CONTRIBUTING.md)

## Credits

The [Windows release notes](https://github.com/PopetoNM/Toptick/releases/tag/windows-v3.2.24-preview.1) list the video encoder and open-source components. Car edits use photographs from Wikimedia Commons. Keep the [photographer credits and licences](https://github.com/PopetoNM/Toptick/releases/download/v3.2.24/Car-Credits.txt) with shared edits and follow the applicable ShareAlike terms.
