![Toptick — Replay the market. Review your trades. Free for Mac and Windows.](docs/images/toptick-replay.png)

# Toptick

**Free, open-source futures replay for macOS and Windows.** Practice on generated MNQ and MES prices, place simulated orders and review your trades in a local journal. Your sessions and drawings stay on your computer.

[Application source](app/) · [Build guide](app/README.md) · [Release checks](.github/desktop-check/) · [Windows playback source](components/opus/) · [AGPL v3](LICENSE) · [Notices](app/NOTICE.md)

## Toptick 3.2.47

- Windows Setup and Update now retry the folder swap when Windows briefly locks the installation directory after Toptick closes.
- Mac and Windows Portable include the same 3.2.47 application source.

- [Reopen older saved sessions](docs/Replay.md#restore-an-older-replay) with the original market history in an optional, read-only `ReplayArchive` folder. Keep the matching saves and price files together in your backups.
- If a local CSV index is damaged, Toptick keeps that symbol unavailable to avoid mixing prices with the archive.
- **MNQ + MES history** shows the London Strategic Edge connection status and saved LSE days. Use **Enter key** or **Change key** to reconnect even if Toptick can’t read the NQ cache.

- Try 20 presets in **Chart settings → Template**. Labels adapt to the background and journal charts follow each session's colors.
- [Take partial exits](docs/Replay.md#partial-exits) by quantity at market or at one or more limit prices.
- Compare entry hours, sessions and days in **Analytics**. Track streaks and net R against recorded initial risk.
- Study price action with linked charts, drawing tools, 1,184 local studies across 19 categories and a PineTS editor.
- Try evaluation or funded account simulations from 21 futures firms. Track simulated payouts and review the plan assumptions before starting. Rules can change. No money changes hands.
- Revisit entries, stops and targets, compare actual trades with skipped setups and create a PNG or MP4 recap.
- Choose five offline practice days, connect a personal data account or import supported local files. Price archives and credentials stay outside the source tree.

## Download

| Toptick 3.2.47 | Install | Verify |
| --- | --- | --- |
| [Mac](Mac/README.md) · Apple silicon, macOS 14+ | [Download DMG](https://github.com/PopetoNM/Toptick/releases/download/v3.2.47/Toptick-3.2.47.dmg) | [SHA-256](https://github.com/PopetoNM/Toptick/releases/download/v3.2.47/SHA256SUMS-Mac.txt) |
| [Windows](Windows/README.md) · x64 preview 1 | [Download Setup](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.47-preview.1/Toptick-3.2.47-preview.1-Setup-x64.exe) · [Portable ZIP](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.47-preview.1/Toptick-Portable-Windows-x64.zip) | [SHA-256](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.47-preview.1/SHA256SUMS-Windows.txt) |

[Application source](https://github.com/PopetoNM/Toptick/releases/download/v3.2.47/Toptick-3.2.47-source.zip) · [Windows Opus source](https://github.com/PopetoNM/Toptick/releases/download/v3.2.47/Toptick-3.2.47-Windows-Opus-source.zip) · [Release history](https://github.com/PopetoNM/Toptick/releases)

**Already have Toptick?** Keep your old installation and backups. This edition uses a separate **Toptick Personal** profile. Your previous replays depend on their original data. Versions 3.2.43, 3.2.44 and 3.2.46 use the same Personal profile. Legacy releases through 3.2.24 and their update channels remain retired.

The Mac app is ad hoc signed and has no Apple notarization. Windows packages have no Authenticode signature. Check the linked hashes before opening a file. You can also [build from source](app/README.md#build-from-a-fresh-extraction).

## Try a replay

![Toptick with a one-minute MNQ chart, a long position drawing, replay controls and the evaluation panel](docs/images/replay.png)

*The screenshots use generated candles and a simulated account. No orders go to a broker.*

1. Click the Toptick logo to open **Sessions**. Choose **New session** (or **New challenge** in Prop mode), then **Classic**. To practice against a drawdown limit, choose **Prop challenge** instead.
2. Select **MNQ + MES · Practice · 1s**. Choose an available practice day shortly before the New York cash open.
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

**[News / Data Wick](docs/Replay.md#data-wick)** draws two horizontal lines at the release high and low. Each ends where price first touches or sweeps that level after the release window. Remove the study to clear its lines. Automatic wicks are off by default.

<details>
<summary>See the indicator library</summary>

![Indicator picker showing search, favorites, built-in studies and Pine scripts](docs/images/studies.png)

</details>

## Review a trade

Open **Journal → Taken** and select a trade. Compare **Entry** and **Exit**, grade the setup and write down what you would change. Choose **After exit** to see how price moved while keeping your recorded result intact.

![Journal showing the entry, exit, risk, fees, grade and notes for the example trade](docs/images/journal.png)

## Updates and market data

Choose **Practice offline** to start without an account. For personal history, use a [London Strategic Edge](https://londonstrategicedge.com/docs/data-access) account or [import your own authorized data](app/README.md#use). Weekly data refresh and app updates are separate settings.

## Credits

Toptick is an independent simulator by Plamen. It has no brokerage connection. The app code is [AGPL-3.0-only](LICENSE). See [third-party notices](app/NOTICE.md), [media terms](app/media/REEL-NOTICES.md), [credits](app/media/Car-Credits.txt) and [earlier release information](docs/Components.md). Personal market data is subject to separate provider terms.
