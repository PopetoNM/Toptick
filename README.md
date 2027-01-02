![Toptick — Replay the market. Review your trades. Free for Mac and Windows.](docs/images/toptick-replay.png)

**Toptick is a free desktop trading simulator.** Step through a session one candle at a time, place a simulated order, then see what happened after you closed it. Your drawings, trades and notes stay on your computer. You can practice offline without an account or API key.

[Download](#download) · [First replay](#try-a-replay) · [Screenshots](#inside-toptick) · [Updates](#updates-and-market-data) · [Help](docs/Help.md)

## Download

| Download | Requirements | Guide |
| --- | --- | --- |
| **[Windows Setup](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Setup.exe)** · Recommended for Windows | Windows 10 or 11, x64 | [Install or resume a download](Windows/README.md) |
| **[Windows Portable](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Portable.exe)** | Windows 10 or 11, x64 | [Keep the app in one folder](Windows/README.md#portable-with-automatic-updates) |
| **[Mac DMG](https://github.com/PopetoNM/Toptick/releases/download/v3.2.24/Toptick-3.2.24.dmg)** · 1.83 GB | Apple silicon, macOS 14 or newer | [Install and verify on Mac](Mac/README.md) |

Keep **5 GB free**. Both Windows starters download about 2 GB on first use. Use the installers above instead of GitHub’s **Code → Download ZIP**.

<details>
<summary>Windows download interrupted?</summary>

Reopen the same Setup file and choose **Retry** to resume. If you prefer a ZIP, get the [small starter ZIP](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Windows-Starters.zip), choose **Extract All**, [verify the file](Windows/README.md#check-the-download) and run **Toptick-Setup.exe**.

</details>

[Can’t find Toptick after restarting Windows?](Windows/README.md#if-toptick-disappears-after-closing)

## Build status

The downloads above remain on **3.2.24** for Mac and **3.2.24-preview.1** for Windows. The next builds under test are **3.2.41** for Mac and **3.2.41-preview.1** for Windows Setup and Portable. They include release-time Data Wick levels, clearer ruler counts and Windows update recovery changes. These builds are still private.

## Try a replay

![Toptick with a one-minute MNQ chart, a long position drawing, replay controls and the evaluation panel](docs/images/replay.png)

*The screenshots use generated candles and a simulated account. No orders go to a broker.*

1. Click the Toptick logo to open **Sessions**. Choose **New session** (or **New challenge** in Prop mode), then **Classic**. To practice against a drawdown limit, choose **Prop challenge** instead.
2. Select **MNQ + MES · 1 minute**. Try **December 7, 2026 at 09:29 New York time**, just before the cash open. This bundled history is synthetic and works offline.
3. Choose **Start session** or **Start challenge**. Click the chart and press **Space** to play or pause. Press **→** to advance one bar. Type `5m` and press **Enter** to switch intervals.
4. Draw a **Long** or **Short** position, then choose **Place order**. Review the quantity, entry, stop and target. Confirm to submit the simulated order.

<details>
<summary>See the session setup</summary>

![Classic session setup showing the market, replay date, start and end times, balance, size and fees](docs/images/session.png)

</details>

## Inside Toptick

| [Compare two markets](docs/Replay.md#compare-two-charts) | [Plan an order](docs/Replay.md#plan-a-trade) |
| --- | --- |
| [![MNQ and MES on the same clock](docs/images/comparison.png)](docs/images/comparison.png) | [![Long drawing with a prefilled three-contract stop order](docs/images/ticket.png)](docs/images/ticket.png) |
| Watch one-minute MNQ and five-minute MES advance together. | Check your dollar risk and adjust the order before submitting. |

### Find an indicator

Open **Indicators** and search by name or abbreviation. Try **Awesome Oscillator** for momentum or **SMT Divergence** on a paired MNQ and MES chart. Star a study to find it again.

<details>
<summary>See the indicator library</summary>

![Indicator picker showing search, favorites, built-in studies and Pine scripts](docs/images/studies.png)

</details>

## Review a trade

Open **Journal → Taken** and select a trade. Compare **Entry** and **Exit**, grade the setup and write down what you would change. Choose **After exit** to see how price moved while keeping your recorded result intact.

![Journal showing the entry, exit, risk, fees, grade and notes for the example trade](docs/images/journal.png)

## Updates and market data

| What you want | Where to go |
| --- | --- |
| Get app updates | On Mac or installed Windows, use **Toptick → Automatic App Updates**. When an update is ready, quit normally and let it finish before reopening. [Windows Portable has its own launcher controls](Windows/README.md#portable-with-automatic-updates). |
| Refresh prices and news | Open **Toptick → Market Data Updates…** to enable weekly checks or choose **Check now**. Delayed NQ minute candles and completed USD news work without a key. |
| Add individual Nasdaq-100 trades | Create a personal key with [London Strategic Edge](https://londonstrategicedge.com/data/), then use **Connect LSE** in Market Data Updates. [See the setup steps and data limits](docs/Replay.md#optional-tick-data). |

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
