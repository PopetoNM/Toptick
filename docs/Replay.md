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

## Plan a trade

1. Draw a **Long** or **Short** position and adjust the entry, stop and target. Click the drawing to select it.
2. Choose **Place order**. Check the side, order type, entry, quantity and exits. The drawing alone leaves the order unsubmitted.
3. Confirm in the ticket. A resting order waits for a matching replay price. Drag **TP** or **SL** on the chart to change an exit.
4. Use **×** on the open position to close it. The purple **BE** tag marks gross break-even. Hover over the stop to check the result after fees.

For an evaluation, choose **Prop challenge** when creating the session. Set the target, drawdown method, maximum size, fees and best-day limit. The trophy panel shows drawdown remaining, including open P&L. A large winning day can increase the profit required to pass.

![Order ticket showing the quantity, entry price, take profit and stop loss from a Long drawing](images/ticket.png)

## Indicators

Open **Indicators**, search for `AO` and add **Awesome Oscillator**. Star it for quick access. Under **Price action**, try SMT Divergence on a paired MNQ and MES replay. Under **Pine scripts**, open Keltner Channels with the code icon and save a personal copy using **Ctrl+S** on Windows or **⌘S** on Mac.

![Indicator picker with search, Price action, Order flow and Pine scripts](images/studies.png)

### Data Wick

1. Load a calendar under **Settings → Updates** with a personal data account. Use **News** to filter releases by impact.
2. Add **Indicators → Price action → News / Data Wick**. For lines alone, turn off **USD release markers** in **Chart settings → Status line**.
3. Set **Data wick window** to 1, 5, 15 or 30 minutes there. The window is independent of the chart interval.

The two horizontal lines follow the release high and low. When the window closes, each line stops at the first subsequent touch or sweep of that price. The other level stays active until reached. Rewinding before a touch reopens the line. A release must have calendar coverage and replay prices to draw.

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
