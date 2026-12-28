# Toptick for Windows

**[Download Toptick-Setup.exe](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Setup.exe)** · **[Download Toptick-Portable.exe](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Portable.exe)** · **[Small ZIP with both starters](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Windows-Starters.zip)** · [Setup checksum](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Setup.exe.sha256)

Windows 10 or 11 · x64 · 3.2.24-preview.1 · 5 GB free

**If a download stopped halfway**, use the small **Windows Setup** above. If you prefer a ZIP, right-click **Toptick-Windows-Starters.zip → Extract All**, then open **Toptick-Setup.exe**. Choose **Install → Open Toptick**. The starter downloads about 2 GB in parts and retries a dropped connection. Leave 5 GB free. Reopen the same starter in the same folder to resume after closing it.

For Portable, keep the new **Toptick-Portable.exe** beside your existing **Toptick Portable Files** folder. Replace the old launcher while Toptick is closed to get the new resume behavior. The app updates separately from its launcher.

Already using the previous Setup or portable launcher? Start Toptick as usual with internet access and automatic updates enabled. Wait for the download, close normally, let the update finish and reopen the same way.

## Drawings and post-exit replay

- Open a trade to see **Latest** drawings, including changes you made after leaving a position. **Original** shows the saved markings at entry or exit.
- Use **After exit**, Play or the candle controls to follow an early exit through prices you’ve already replayed. The actual Exit marker and recorded P&L stay fixed.
- Draw directly in the journal and **Jump to trade**. Edits sync to the same session’s chart. Undo and redo work in replay, and the main clock stays paused.

## CVD, custom periods and journal fixes

- Fixed hourly CVD on custom timeframes that don’t divide evenly into an hour. Linked charts keep the same tape source.
- Fixed custom periods on Bitcoin charts and added size checks before opening large trade files. Imports support up to 128 MiB and 3 million executions per file.
- The journal keeps your notes and grades, preserves separate drawings for entry and exit, and avoids matching moved positions to the wrong trade.
- Weekly price and news downloads reject partial responses. Cached data stays available if a request fails.

## Trade journal, Delta and app updates

- **Jump to trade** opens the full chart at entry on the original timeframe. Select **Original** to inspect the saved drawings. Older trades may only have a snapshot from exit. **Return to replay** takes you back without moving the session clock.
- **Taken** shows filled Buy and Sell orders. Long and Short drawings go to **To review** and move to **Missed** if price touches entry without a fill. Choose **Tried** or **Faded** to record your decision. Setups stay out of trade counts and P&L.
- Type a custom interval like **7m** or **90m** and press **Enter** to save it across both windows. Select a position drawing for **Open journal** or **Place order**. The prefilled ticket waits for your confirmation.
- Find **Volume Delta** and **CVD** candles in Indicators → Order flow. Use signed NQ/MNQ trade imports or Binance taker volume. **Reported only** leaves missing data blank. Estimates use candle price and volume.
- See update progress and a **TT** error code with recovery steps if an update fails. Choose **Toptick → Automatic App Updates** on Mac or Windows Setup. For Portable, hold Shift when opening the launcher and choose Yes. To see progress on Portable, replace the launcher once with this release’s copy next to your existing folder.

## Automatic updates and recovery

On Mac or an installed Windows copy, open **Toptick → Automatic App Updates**. A checkmark enables automatic downloads. On Mac, click once if you see a dash. **Check for App Updates…** starts a manual check. On Windows Portable, hold **Shift** as you open **Toptick-Portable.exe** and choose **Yes**. If you have an older Portable launcher, replace the launcher once beside your existing **Toptick Portable Files** folder. Keep the folder and your saves in place.

During an update, the progress bar moves while Toptick checks and verifies files. A percentage appears when the updater reports a measured total. You can dismiss the notice and keep trading. Select the status in the Toptick menu to see it again. When the update is ready, quit normally and let installation finish before reopening. Market data updates have a separate setting.

| Code | Recovery |
| --- | --- |
| TT-101 | Check the internet connection and retry. |
| TT-102 | The update failed verification. Retry from the official release. |
| TT-103 | Free at least 5 GB of disk space. |
| TT-104 | Check that Toptick can write to its update folder. |
| TT-105 | Close all copies of Toptick before trying the installation again. |
| TT-106 | Use a supported system and a writable installation folder. On Mac, drag Toptick out of the disk image before opening it. |
| TT-107 | Reopen Toptick and check for updates again. |

## SMT labels

SMT labels now move around tall wicks, chart controls and other labels on both screens. A dotted guide connects a moved label to its signal. If the second pivot scrolls offscreen, the label follows the visible part of the line.

The divergence rules, confirmation timing and saved indicator settings are unchanged.

Installed Windows copies retry a temporarily interrupted update check up to three times at startup before waiting an hour.

## Replay and recovery fixes

Saved replays now have better protection against interrupted reads. Undo keeps trade notes, and using Space after clicking Buy or Sell no longer repeats the order. The journal remembers the interval used on the second screen.

Clock speeds now use the same price resolution for active orders when the archive covers the trade. The prop account also handles exact consistency thresholds and backtest extensions across trading days.

## Backtest calendar

Click the end date on the replay toolbar to see the calendar next to your start and replay dates. Choose a day, jump a week or a month from the replay date, or use **Last available**. Preview the final bar before saving. For closed days, the preview shows the previous available close.

In **New session**, click the calendar beside **End date**. You can also type a date as YYYY-MM-DD or clear it to restore all available history.

## Linked chart windows

Click the chain next to **Screens** or **Link** in the second window. Pan or zoom either chart and the other follows, even with different timeframes. Click the chain again to explore independently. Drawings and replay stay shared.

## Indicator pane fix

Hiding or removing a Pine oscillator or an order flow study such as CVD now gives the space back to the chart immediately. You can stay on the same timeframe.

## Rectangle labels and fixes

- On either screen, click inside a rectangle and type, or double-click to edit its label. Drag through the fill to pan. Enter saves and Esc cancels.
- Letters and numbers start labels on selected drawings. Keyboard activation of buttons no longer starts replay by accident.
- Locked risk now recalculates quantity when you preview a different setup. Orders stay blocked if one contract would exceed the budget.
- Same-session jumps can continue across loaded bars, including on the last backtest day. Canceling a new session while history loads leaves the current replay in place.
- Hide P&L now masks results in the session list, journal, trade review, calendar and trade ledger. Analytics stays hidden when the selection includes private trades.

## Faded setup performance

- **Journal → Faded** shows your session’s win rate, missed gains, avoided losses and net P&L if you had taken the setups. Open a card to check its size, entry and outcome times.
- Only confirmed TP or SL outcomes through the replay clock count. A win means a positive result after both fees. Each setup is evaluated independently, including overlapping plans. These estimates never affect your account, prop limits or executed trades.
- New setups save the drawing’s risk-based size rounded down to whole trading units, with a minimum of one and a cap at the account limit. Older setups assume one unit and use the session fee. Hide P&L hides the amounts.

## Automatic outcomes for faded setups

- Right-click an unfilled Long or Short drawing and choose **Mark as faded**. Open **Journal → Faded** to see **Waiting for entry**, **In play**, **TP hit** or **SL hit**. Open the card for the entry and outcome bar times. Previously saved setups work too.
- Tracking starts when you mark the setup. The entry must match the current price or fall within a later replay bar. A target reached before entry does not count. The check uses the underlying replay bars through your current replay time, even on a larger chart timeframe.
- **Order unclear** means the bar cannot prove which touch came first. Tracking stops at a data break, the backtest end or the futures session close. Faded results never change P&L, trade statistics or prop limits.

## Skipped setups and liquidity

- Right-click an unfilled Long or Short drawing and choose **Mark as faded**. You can also select the drawing and choose **Open journal**. Add your grade, targets and reason for passing.
- **Journal → Faded** keeps the original timeframe, chart colors, entry, stop and target, even after you remove the drawing. Skipped setups appear in time order and stay out of trade counts, P&L and prop results. If you take that plan later, the notes follow the fill.
- **ATH** is now a liquidity target. Label a line **ATH** or **All-time high** to have the journal recognize a profitable long exit at that level when the exit candle touches it.

## Replay and second screen

- The replay timeline shows the session end date. The second screen opens with the main chart’s controls and studies. Hide P&L applies to both headers.

## Portable with automatic updates

1. Close Toptick. Save **[Toptick-Portable.exe](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Portable.exe)** in a writable folder with 5 GB free. [Check the file](#check-the-download).
2. A **Toptick-Portable-Windows-x64.zip** from this same release works offline next to the launcher. Otherwise it downloads the app from GitHub on first launch.
3. Double-click **Toptick-Portable.exe**. Keep the **Toptick Portable Files** folder it creates beside it. Use this launcher each time you open Toptick.

The launcher checks for signed app updates daily while running and catches up on launch. It reuses matching history, downloads changes in the background and activates them after a normal exit. The previous version stays available until the new version closes successfully. Weekly market updates have separate settings inside Toptick.

Hold **Shift** while opening the launcher to see update status. Choose **Yes** to enable updates and check now, **No** to disable them or **Cancel** to keep your preference. Your replays and journal remain in your Windows profile.

**Already using the ZIP from Discord?** Opening the extracted `Toptick.exe` still starts the old copy. Use the launcher above for automatic app updates. You can keep your old files until you have checked your session.

## Install with automatic updates

1. Close Toptick. On your PC, download **Toptick-Setup.exe** above. The new installer is under 1 MB.
2. Open **File Explorer → Downloads**. [Check the file](#check-the-download), then double-click the new **Toptick-Setup.exe**. If Windows hides extensions, look for **Toptick-Setup** with type **Application**.
3. Choose **Install**. Setup checks the portable ZIP if it is in the same folder. Otherwise it downloads about 2.06 GB from GitHub. Setup automatically retries a dropped connection. If it stops, click **Retry** to continue.
4. Choose **Open Toptick**. Next time, open **Start → Toptick**.

**Switching from portable?** Keep the matching `Toptick-Portable-Windows-x64.zip` next to the installer in Downloads. The installed app uses the same Windows account’s local sessions, drawings and journal. Opening `Toptick.exe` inside the extracted portable folder still starts the portable version.

## If Setup fails

Close Toptick, check free space and retry. If installation finished but the shortcut fails, press **Win+R**, paste `%LOCALAPPDATA%\Programs\Toptick\Current\Toptick.exe` and press **Enter**. Include the setup stage and code if reporting an error.

If a large browser download stops, use the [small starter ZIP](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Windows-Starters.zip) or Windows Setup at the top. Setup retries automatically. If it asks you to retry, check the connection and click **Retry**. Keep the same starter in the same folder to reuse the partial download.

## Full portable ZIP with manual updates (about 2 GB)

1. [Download the portable ZIP](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Portable-Windows-x64.zip) and [check the download](#check-the-download).
2. In **Downloads**, right-click `Toptick-Portable-Windows-x64.zip` and choose **Extract All → Extract**.
3. Open **Downloads → Toptick-Portable-Windows-x64 → Toptick.exe**. Windows may show **Toptick** with type **Application**.

Keep the extracted files together. Opening the app inside the ZIP or moving the EXE alone can cause missing-file errors. There is no Setup file in this ZIP. It shares your Windows sessions and weekly data checks. For a new portable version, extract the new ZIP into a fresh folder.

## Already have the offline [Setup ZIP](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Windows-x64.zip)?

1. Open **File Explorer → Downloads** and find `Toptick-Windows-x64.zip`. Allow 7 GB of free space.
2. Right-click it and choose **Extract All → Extract**. Keep the default destination.
3. Open **Downloads → Toptick-Windows-x64 → Toptick-Setup.exe**. It may appear as **Toptick-Setup** with type **Application**. Choose **Install → Finish**.
4. Open **Start → Toptick**.

**If you see `Toptick-main.zip` or a folder with `Mac`, `Windows` and `README.md`**, you have the repository files. There is no installer inside. Use [Toptick-Setup.exe](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Setup.exe) at the top of this page.

If you saved the download somewhere else, press **Ctrl+J** in Chrome or Edge and choose **Show in folder** beside the download.

## Check the download

This preview lacks an Authenticode certificate, so SmartScreen may show an unknown publisher warning. Leave Windows protections enabled. In PowerShell, run the command for your download and compare the result with the linked checksum. Stop if it differs.

**[Small starter ZIP SHA-256](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Windows-Starters.zip.sha256)**

```powershell
Get-FileHash "$HOME\Downloads\Toptick-Windows-Starters.zip"
```

**[Portable launcher SHA-256](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Portable.exe.sha256)**

```powershell
Get-FileHash "$HOME\Downloads\Toptick-Portable.exe"
```

**[New Setup SHA-256](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Setup.exe.sha256)**

```powershell
Get-FileHash "$HOME\Downloads\Toptick-Setup.exe"
```

**[Offline installer SHA-256](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-3.2.24-preview.1-Setup-x64.exe.sha256)**

```powershell
Get-FileHash "$HOME\Downloads\Toptick-3.2.24-preview.1-Setup-x64.exe"
```

**[Setup ZIP SHA-256](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Windows-x64.zip.sha256)**

```powershell
Get-FileHash "$HOME\Downloads\Toptick-Windows-x64.zip"
```

**[Portable ZIP SHA-256](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Portable-Windows-x64.zip.sha256)**

```powershell
Get-FileHash "$HOME\Downloads\Toptick-Portable-Windows-x64.zip"
```

[Release notes](https://github.com/PopetoNM/Toptick/releases/tag/windows-v3.2.24-preview.1) · [First replay](../README.md#try-a-replay)

## Updates and local data

The installed app has **Toptick → Automatic App Updates** on by default. It checks daily while open and catches up on launch. A verified update downloads in the background. Quit normally after your session, give the installer time to finish, then reopen. Choose **Check for App Updates…** for an immediate check. The separate Update download is for Toptick itself.

The portable launcher and installed app both check weekly for delayed NQ minutes and completed USD news when enabled.

For optional NQ ticks, open **Toptick → Market Data Updates… → Connect LSE**. Each tester needs their own [London Strategic Edge key](https://londonstrategicedge.com/data/). Tick downloads run weekly when connected and enabled. This derived feed supports individual prints and one-second replay. Direction is estimated. It has no exchange bid/ask or order book.

Reinstalling or uninstalling keeps your data in `%APPDATA%\Toptick\Replays`. Disconnect LSE first to remove the saved key. If reporting an issue, include the Windows version, preview number and steps to reproduce it. Keep keys, account details and private notes out of reports.

## Windows verification

[Installed upgrade](https://github.com/PopetoNM/Toptick/actions/runs/52305965039) · [Portable upgrade](https://github.com/PopetoNM/Toptick/actions/runs/52305943523) · [Public launcher](https://github.com/PopetoNM/Toptick/actions/runs/52306921428) · [Public Setup](https://github.com/PopetoNM/Toptick/actions/runs/52305982718) · [Offline wizard](https://github.com/PopetoNM/Toptick/actions/runs/52305979336) · [Setup ZIP](https://github.com/PopetoNM/Toptick/actions/runs/52305973958) · [Portable ZIP](https://github.com/PopetoNM/Toptick/actions/runs/52305378431)
