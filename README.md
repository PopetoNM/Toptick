# Toptick

Practice trades on historical charts. Your replays, drawings and journal stay on your computer.

| Platform | Download | Installation guide |
| --- | --- | --- |
| Windows 10 or 11 · x64 | **[Windows Setup (.exe)](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Setup.exe)** · **[Portable with auto-updates](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Portable.exe)** · **[Small ZIP](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Windows-Starters.zip)** | [Windows instructions](Windows/README.md) |
| macOS 14+ · Apple silicon | **[Download Mac DMG](https://github.com/PopetoNM/Toptick/releases/download/v3.2.24/Toptick-3.2.24.dmg)** | [Mac instructions](Mac/README.md) |

**Windows ZIP** · Right-click **Toptick-Windows-Starters.zip → Extract All**, then open **Toptick-Setup.exe**. The starter handles the 2 GB download and resumes after interruptions. Keep 5 GB free.

**Windows Setup** · Close Toptick and open **Downloads → Toptick-Setup.exe**. Select **Install → Open Toptick**. Use **Start → Toptick** next time. The installed app checks for updates daily and applies downloaded updates on normal exit.

**Windows Portable** · Save **[Toptick-Portable.exe](https://github.com/PopetoNM/Toptick/releases/download/windows-v3.2.24-preview.1/Toptick-Portable.exe)** in a writable folder and use it to open Toptick every time. It keeps the app and updates beside the launcher. A matching portable ZIP in that folder can be reused. An extracted `Toptick.exe` alone needs manual app updates. [Portable instructions](Windows/README.md#portable-with-automatic-updates)

> GitHub’s green **Code → Download ZIP** button downloads `Toptick-main.zip`. It only contains repository files. Use the download links in the table above.

**Mac** · Drag Toptick to Applications. **Toptick → Automatic App Updates** checks daily while the app runs. With automatic downloads enabled, let the update finish, then quit normally and reopen.

## New in 3.2.24 for Mac and Windows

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

## SMT labels

SMT labels stay visible beside their divergence lines when candles crowd together or the chart moves. A dotted guide connects a displaced label to its signal.

Windows also retries interrupted update checks at startup.

## Replay and recovery fixes

Replay and journal fixes protect saved sessions and trade notes. Replay speed no longer changes price resolution during active orders.

## Backtest calendar

Pick a backtest end date on the new calendar. Jump a week or a month from the replay day, or select the last available date. Preview the final bar before saving.

## Linked chart windows

Click the chain next to Screens or Link in the second window to pan and zoom both charts together, even on different timeframes. Click again to move them independently.

## Indicator pane fix

Hide or remove a Pine oscillator or an order flow study like CVD and the remaining panes resize immediately. No timeframe switch is needed.

## Rectangle labels and fixes

Click inside a rectangle and start typing, or double-click to edit its label. Drag through the fill to pan. Labels work on both screens.

## Faded setup performance

Open **Journal → Faded** for a separate session win rate, missed gains, avoided losses and net P&L after fees. Only resolved setups count. Your trading results stay unchanged.

## Automatic outcomes

Open **Journal → Faded** to see whether a skipped setup reached TP or SL first. Results follow your replay clock and never affect your balance or stats.

## Faded setups and synced charts

Right-click a Long or Short drawing and choose **Mark as faded**. Review skipped setups in **Journal → Faded**, separate from P&L. **ATH** is now a liquidity target. The second screen and replay end date also have new controls.

## Indicators

Open **Indicators → Price action** for SMT Divergence, Fair Value Gaps, Liquidity Sweeps and CISD. SMT compares MNQ and MES and labels the contract that broke the level. Under **Technicals**, try Supertrend and Stochastic RSI. The chart also has improved label spacing, dark mode colors and 10s and 45s intervals on supported data.

## Also available

Choose a backtest end date, track challenge limits and save your drawing styles. Lines stay attached to candle wicks when you change timeframes. Pan through a gap or drag its border to move it. You can also zoom each screen independently.

## Try a replay

- Open **Sessions → New session**. Pick **Classic** for practice or **Prop challenge** for an evaluation. Set an optional end date to stop at the final available bar in that range.
- Select **MNQ + MES** for the bundled micro contracts. The historical Alltra candles are synthetic. For a first check, try December 7, 2026 at 09:29 New York time.
- For full-size **NQ**, open **Toptick → Market Data Updates…** and wait for the NQ minute count. Select **Check now** if needed, then create an NQ session on a date in that range. One NQ contract is $20 per point and $5 per tick. Review fees and size limits before starting.
- With the chart focused, type `7m`, `90`, `2h` or `1D` and press **Enter**. Try **Esc** to cancel. A bare number means minutes. Use `1M` for one month.
- Open **Indicators** and search for `AO`. Star Awesome Oscillator and add it to the chart. Under **Pine scripts**, click the code icon for Keltner Channels and save a personal copy with **Ctrl+S** on Windows or **⌘S** on Mac. After restarting, check **Favorites** and **My scripts**.
- Press **Space** to play or pause and **→** to advance a bar. Try a simulated market sell while paused. Click **×** on the entry line to close it. Drag TP or SL to change an exit. When price has moved in your favor, drag SL to within one tick of break-even. The purple **BE** tag shows gross break-even. Hover over the stop to see the result after fees.
- For ICT, draw a line while holding **Shift**, edit its text and test the left entry handle on a position drawing. For Order Flow, compare the developing VP and TPO in two chart panes. Try the lightning bolt for USD news. Actual values appear at release time.
- On the trophy panel, Classic offers **Start prop challenge**. This creates a separate evaluation and leaves the original account intact.
- In **Screens**, choose **Open synced window**. Try VP + TPO or VWAP + delta on the second display. Step the main chart and compare the timestamps.
- Close and reopen Toptick. Verify the replay time, trades and drawings.

## Review a trade

1. Close a simulated position. When you’re flat, replay pauses and the journal opens if **Open after exit** is enabled. **Journal** on the right also lets you choose a session and browse trade cards in entry order. Partial exits have their own cards.
2. Select **Open chart** and **Fit**. Compare the entry and exit with your drawings, timeframe and colours. Jump between **Entry** and **Exit** without moving the replay clock.
3. Check any suggested liquidity target or confluence against your plan. For example, an exit near a marked equal high can suggest **EQH**. Remove an incorrect match and use **+ Add** for your own checklist items.
4. Record your grade, execution score, reasoning and notes. Reopen the trade after a restart to check your changes. To keep replay moving when you close a position, switch off **Journal → Open after exit**.

## Make a trade video

1. Open **Journal**, select a trade and click **Create video**. Pick square, story or widescreen.
2. Keep the plain background, drop in a photo or video, or open **Car edits**. Choose a brand and click a model for one shot or **Use all four** for a sequence.
3. **Chart & colour** starts with the entry chart. Check the timeframe, try **White line** to trace closing prices and switch off **Show net P&L** to hide the cash result. The symbol, date, fill prices and size remain visible.
4. Open **Music** to preview 30 original clips, load an audio file or leave the video silent. Choose **Beat cuts** with an included track to sync the transitions. A background video is muted unless you select **Use video soundtrack**.
5. Choose 6, 9 or 12 seconds, adjust the start time and volume, then press play. **Export MP4** saves a 24 fps movie. **Save PNG** saves the last frame. Toptick processes the media on your device and leaves journal notes out of the export.

The chart uses the recorded timeframe and colours when available. Change the interval in the editor without changing your replay. Entry and exit mark simulated fills. The chart stops at the exit. Trades without enough price history show the recorded fills only.

## Report a problem

In the Toptick Discord, use **#bug-reports** with the platform and topic tags. Include the build, operating system version, instrument, replay date, timezone, timeframe, steps, expected result and what happened. Crop personal information from screenshots.

## Credits

See the [Windows release](https://github.com/PopetoNM/Toptick/releases/tag/windows-v3.2.24-preview.1) for the video encoder, open-source component links and Windows credits.

The car edits use 40 photographs from Wikimedia Commons. [See each photographer, source and licence](https://github.com/PopetoNM/Toptick/releases/download/v3.2.24/Car-Credits.txt). Photos may be resized, cropped, shaded or animated. Keep the credits with any shared edits and apply the corresponding ShareAlike terms where required. The 30 included music clips are original Toptick instrumentals you can use in your videos.
