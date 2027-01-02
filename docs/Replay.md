# Replay guide

[Downloads](../README.md) · [First replay](../README.md#try-a-replay) · [Trade journal](../README.md#review-a-trade) · [Help](Help.md)

## Compare two charts

Select **MNQ + MES** in a new session. Open **Screens** and choose a side-by-side layout. Set MNQ to one minute and MES to five minutes. Both charts follow the same replay clock.

![Example of a one-minute MNQ chart next to a five-minute MES chart using generated prices](images/comparison.png)

For another monitor, choose **Screens → Open synced window**. Click the chain next to **Screens** or **Link** in the other window to pan and zoom both charts together. Click again to move them independently.

## Replay controls

| With the chart focused | Action |
| --- | --- |
| **Space** | Play or pause |
| **→** or **Shift + →** | Advance one bar or ten bars |
| Type `7m`, `90`, `2h` or `1D`, then **Enter** | Set the chart interval. A number alone means minutes. Use uppercase `M` for months. |
| **N** | Jump to the next New York cash open |
| **J** | Review the selected position or the latest trade |
| **Esc** | Cancel an interval change or return to the cursor |

To limit a backtest, set **End date** when starting it. The preview shows the last available bar. Change the range later in **Account** or **Challenge**. Rewinding creates a separate session so the original trades and drawings stay available.

## Chart colors

Open **Chart settings → Template** to search 20 light and dark presets. Try a palette, then use **OK** to keep it or cancel to restore the previous chart. Use **Save as…** for your own style. Labels and drawings adapt for contrast without changing saved swatches.

Journal previews follow the session chart by default. In the appearance settings you can also fix previews to Light or Dark. Changing the look leaves saved trade data intact.

## Plan a trade

1. Draw a **Long** or **Short** position and adjust the entry, stop and target. Click the drawing to select it.
2. Choose **Place order**. Check the side, order type, entry, quantity and exits. The drawing alone leaves the order unsubmitted.
3. Confirm in the ticket. A resting order waits for a matching replay price. Drag **TP** or **SL** on the chart to change an exit.
4. Use **×** on the open position to close it. The purple **BE** tag marks gross break-even. Hover over the stop to check the result after fees.

For an evaluation, choose **Prop challenge** when creating the session. Set the target, drawdown method, maximum size, fees and best-day limit. The trophy panel shows drawdown remaining, including open P&L. A large winning day can increase the profit required to pass.

![Order ticket showing the quantity, entry price, take profit and stop loss from a Long drawing](images/ticket.png)

## Partial exits

After entry, choose **Partials** on the position or in the ticket. A long uses sell limits above the market. A short uses buy limits below the market. Add quantities and prices, then save. For three contracts you can assign one each to TP1 and TP2, leaving one for the final take profit. Keep intermediate limits inside the final TP.

Drag a target to adjust it or use its **×** to cancel only that limit. To reduce immediately, choose **Close at market**, enter a whole quantity, check the price and confirm. Reductions shrink the farthest limits first when needed. The stop stays on the remaining position. If the order of touches is ambiguous, the stop takes priority.

Every simulated exit is a separate journal record. **Analytics** groups actual exits by quote currency. Review entry sessions, hours, weekdays, direction, streaks and daily results. Net R uses the initial stop and the size closed, after fees. Exits with missing risk or changed average entry are excluded from R. Skipped setups stay separate.

## Indicators

Open **Indicators**, search for `AO` and add **Awesome Oscillator**. Star it for quick access. Under **Price action**, try SMT Divergence on a paired MNQ and MES replay. Under **Pine scripts**, open Keltner Channels with the code icon and save a personal copy using **Ctrl+S** on Windows or **⌘S** on Mac.

![Indicator picker with search, Price action, Order flow and Pine scripts](images/studies.png)

### Data Wick

1. Load a calendar under **Settings → Updates** with a personal data account. Use **News** to filter releases by impact.
2. Add **Indicators → Price action → News / Data Wick**. For lines alone, turn off **USD release markers** in **Chart settings → Status line**.
3. Set **Data wick window** to 1, 5, 15 or 30 minutes there. The window is independent of the chart interval.

4. Use **Remove** on the study or in the indicator picker to clear the lines. **Automatic data wick** is off by default. Removing the study turns that option off, too. Calendar pins remain independent.

The two horizontal lines follow the release high and low. When the window closes, each line stops at the first subsequent touch or sweep of that price. The other level stays active until reached. Rewinding before a touch reopens the line. A release must have calendar coverage and replay prices to draw.

## Restore an older replay

If you already use Toptick Personal 3.2.43, 3.2.44 or 3.2.46, 3.2.47 opens the same profile. Back it up before upgrading. If your older replays are missing, first check whether they came from the legacy app.

1. Quit both apps. Keep your older installation and back up both profiles.
2. Follow the [profile and migration instructions](../app/README.md#previous-sessions-and-lse-status) for your system. Copy older session files only into an empty profile. Keep any existing saves separate.
3. Inside the Personal profile, place your original unpacked `History` and optional `Markets` folders under `ReplayArchive`. Keep each `index.json`, hourly file and daily folder intact. On Windows, `ReplayArchive` is alongside `Replays`.
4. Reopen Toptick and check the session, drawings and dates. If a folder is damaged or conflicts with a CSV market, quit and move `ReplayArchive` outside the profile before trying again. Keep your original files.

Toptick reads this optional folder without modifying it. Practice candles, new LSE downloads and CSV imports cannot reproduce another feed's prices. The downloads contain no market archive or personal key.

Only copy weekly caches between installations on the same operating system. Mac and Windows use different cache formats. When switching platforms, keep the original cache and use your own account to download any new data on the destination. Never move a saved key file.

## Reconnect London Strategic Edge

Open **Settings → Updates → MNQ + MES history**. Check the connection status and use **Enter key** or **Change key** if needed. You can reconnect even if the NQ cache is unreadable. On Mac, **Use previous key** requests permission to reuse a previous key when available. For a paired replay, wait for **Both markets available**. In **New session**, select **MNQ + MES · 1s · London Strategic Edge** and choose the downloaded date. The saved day counts cover LSE downloads only. A zero here can coexist with a working local replay archive.

## Market data and order flow

- **Practice offline** generates five paired MNQ and MES days. For personal MNQ and MES history, connect your own London Strategic Edge account and choose a week.
- **Settings → Markets** offers NQ and ES downloads and local foreign exchange and Bitcoin imports. **Settings → Updates** controls weekly checks for NQ minutes and calendar events.
- **Volume Delta and CVD** are under **Indicators → Order flow**. Import signed NQ or MNQ executions under **Order Flow → Trades** or use Binance taker volume on Bitcoin. **Reported only** leaves gaps where reported data is unavailable. Candle estimates infer direction from price and volume.

### Optional tick data

Connect your personal [London Strategic Edge account](https://londonstrategicedge.com/docs/data-access) to use NQ trades. Check **Global Markets** access and generate a personal key. Choose **Enter key** inside Toptick. After the download completes, select a date inside its range. NQ trade direction is estimated. Prices may differ from exchange data. See [setup, quotas and attribution](../app/README.md#use).

## Review a skipped setup

Open **Journal → Taken** for fills. Unfilled drawings start in **To review** and move to **Missed** on an entry touch without a fill. Choose **Tried** or **Faded** to record your decision.

**Journal → Faded** tracks hypothetical outcomes through your current replay time. If both levels traded within a bar and the order is unknown, the result stays **Order unclear**. Hypothetical gains and losses stay separate from your account and trading results.

## Make a trade video

1. In **Journal**, select a trade and choose **Create video**. Pick square, story or widescreen.
2. Choose a background. **Chart & colour** lets you change the chart style and hide net P&L. The symbol, date, fill prices and size remain visible.
3. Preview the clip, then choose **Export MP4** or **Save PNG**. Journal notes stay out of the export. For car backgrounds, follow the [credit and licensing instructions](../README.md#credits).
