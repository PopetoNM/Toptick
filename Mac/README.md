# Toptick for Mac

**[Download the Mac DMG · 1.83 GB](https://github.com/PopetoNM/Toptick/releases/download/v3.2.24/Toptick-3.2.24.dmg)**

Apple silicon · macOS 14 or newer · 3.2.24

[Checksum](https://github.com/PopetoNM/Toptick/releases/download/v3.2.24/Toptick-3.2.24.dmg.sha256) · [Release notes](https://github.com/PopetoNM/Toptick/releases/tag/v3.2.24) · [First replay](../README.md#try-a-replay)

## Installation

Build 44 is locally signed and lacks Apple notarization. Gatekeeper may prompt for approval on first launch.

1. Check **Apple menu → About This Mac** for an Apple M-series chip and macOS 14 or newer. Allow at least 5 GB of free space.
2. Save the DMG and checksum file above in Downloads. In Terminal, verify the download before opening it with `cd ~/Downloads && shasum -a 256 -c Toptick-3.2.24.dmg.sha256`. Check for `Toptick-3.2.24.dmg: OK`. Stop if verification fails.
3. Save your work and quit Toptick. Double-click the DMG. Drag **Toptick** onto **Applications**. If updating, replace the copy in the same Applications folder. Eject the image and launch the installed copy.
4. This test build has a local signature and lacks Apple notarization. If macOS cannot verify the developer and you trust this copy, use **System Settings → Privacy & Security → Open Anyway** after the first launch attempt. Authenticate and confirm Toptick. A new build may require another approval. Leave Gatekeeper enabled. Stop on a damage, tampering or malware warning. [Apple’s instructions](https://support.apple.com/en-gb/102445)
5. In **Toptick → About Toptick**, check the version. Keep only one copy running.

DMG SHA-256

`b351e261c7d692fe99e2ddb3b2ecf0bf4232f336709ad187e10660dbcd4aac93`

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

## Indicators

Open **Indicators → Price action** on an MNQ or MES replay. Select **SMT Divergence** to compare the two contracts even if only one chart is open. The label names the contract that broke the level. The default **Sweep + reclaim** matches the journal rule. **Confirmed swings** waits for the next candle to close. In the synced window, select **SMT divergence** to use that screen’s interval.

The same category includes **Fair Value Gaps** with a dashed midpoint, **Liquidity Sweeps** and **CISD**. Find **Supertrend** and **Stochastic RSI** under **Technicals**. The new studies are optional and your existing chart layout is preserved.

## Updates and data

Install the DMG once. **Toptick → Automatic App Updates** checks for signed releases daily while Toptick runs. A checkmark enables background downloads. A dash means checks only. Select the item to enable downloads. If an update is ready, the Toptick menu shows the pending version. Quit normally after your replay and reopen Toptick to finish. You can also choose **Check for App Updates…** to install an available version sooner.

From 3.2.23, the patch for this build is about 41 KB. If the patch cannot be applied, Sparkle can download the complete installer. Keep at least 5 GB free and run Toptick from a writable Applications folder. macOS may ask you to authorize the update or approve the new build. If the update fails, check the installed version in **About Toptick** and use the verified DMG above. Keep your saved sessions in place.

Weekly updates are separate. They run while the app is open and catch up on launch, refreshing NQ one-minute bars delayed at least 24 hours and completed USD news. Reopen an active NQ session to apply downloaded changes. Other markets keep their original history.

A fresh NQ minute download requests up to 28 recent days. Feed gaps and missing or zero volumes are possible. Results can differ from a broker or another contract roll. For continuous NQ ticks, connect your own London Strategic Edge key in **Market Data Updates**. Toptick checks for those ticks weekly and keeps them separate from the delayed minute bars. Tick direction is estimated. This feed has no CME order book or historical bid/ask quotes. Signed trades can be imported in **Order Flow → Trades** on MNQ and NQ. Trade notes and drawings stay on this device.
