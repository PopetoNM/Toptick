# Toptick for Mac

Toptick is a trading simulator for replaying historical markets, practicing entries and exits, and studying volume profiles and order flow. It runs on Apple silicon Macs with macOS 14 or newer.

**[Download Toptick 3.2.2 for Mac](https://github.com/PopetoNM/Toptick/releases/download/v3.2.2/Toptick-3.2.2.dmg) · [Checksum file](https://github.com/PopetoNM/Toptick/releases/download/v3.2.2/Toptick-3.2.2.dmg.sha256) · [Release notes](https://github.com/PopetoNM/Toptick/releases/tag/v3.2.2)**

**Mac test build 22 · about 1.8 GB.** This download is locally signed and has no Apple notarization. Gatekeeper rejects this local signature by default. Review the steps below before installing. The older 3.1.1 and 3.1.2 builds remain on hold.

## Install the Mac test build

1. Check **Apple menu → About This Mac** for an Apple M-series chip and macOS 14 or newer. Allow at least 5 GB of free space.
2. Save the DMG and checksum file above in Downloads. In Terminal, verify the download before opening it with `cd ~/Downloads && shasum -a 256 -c Toptick-3.2.2.dmg.sha256`. Check for `Toptick-3.2.2.dmg: OK`. Stop if verification fails.
3. Save your work and quit Toptick. Double-click the DMG. Drag **Toptick** onto **Applications**. If updating, replace the copy in the same Applications folder. Eject the image and launch the installed copy.
4. This test build has a local signature and lacks Apple notarization. If macOS cannot verify the developer and you trust this copy, use **System Settings → Privacy & Security → Open Anyway** after the first launch attempt. Authenticate and confirm Toptick. A new build may require another approval. Leave Gatekeeper enabled. Stop on a damage, tampering or malware warning. [Apple’s instructions](https://support.apple.com/en-gb/102445)
5. In **Toptick → About Toptick**, check the version. Keep only one copy running.

DMG SHA-256

`77281b75e55d590dc17f23670b2a8b29e52aa1f491c0772f07b4d8c12fe5971d`

## Make a trade video

1. Open **Journal** on the right, select a closed trade and click **Create video**.
2. Choose **1:1**, **9:16** or **16:9**. Pick a moving scene or choose a photo or video. Use **Shade** to keep prices legible.
3. Pick **Orbit** or **Drift**, load your own audio with the upload button, or keep it silent. Set duration and volume, then press play.
4. Choose **Export MP4** or **Save PNG**. Toptick saves locally. It leaves out journal notes and the original sound of background videos. Turning off net P&L hides the dollar figure. Prices, dates, size and symbol stay visible.

The animation follows sampled candle closes between simulated fills. Same-bar trades and trades without enough history show the two fills only.

## Try a replay

- Open **Sessions → New session**. Pick **Classic** for unrestricted practice or **Prop challenge** for a simulated evaluation.
- Select **MNQ + MES** for the bundled micro contracts. The historical Alltra candles are synthetic. For a first check, try December 7, 2026 at 09:29 New York time.
- For full-size **NQ**, open **Toptick → Market Data Updates…** and wait for the NQ minute count. Select **Check now** if needed, then create an NQ session on a date in that range. One NQ contract is $20 per point and $5 per tick. Review fees and size limits before starting.
- With the chart focused, type `7m`, `90`, `2h` or `1D` and press **Enter**. Try **Esc** to cancel. A bare number means minutes. Use `1M` for one month.
- Open **Indicators** and search for `AO`. Star Awesome Oscillator and add it to the chart. Under **Pine scripts**, click the code icon for Keltner Channels and save a personal copy with **⌘S**. After restarting, check **Favorites** and **My scripts**.
- Press **Space** to play or pause and **→** to advance a bar. Try a simulated market sell while paused. Click **×** on the entry line to close it. Drag TP or SL to change an exit. When price has moved in your favor, drag SL to within one tick of break-even. The purple **BE** tag shows gross break-even. Hover over the stop to see the result after fees.
- For ICT, draw a line while holding **Shift**, edit its text and test the left entry handle on a position drawing. For Order Flow, compare the developing VP and TPO in two chart panes. Try the lightning bolt for USD news. Actual values appear at release time.
- On the trophy panel, Classic offers **Start prop challenge**. This creates a separate evaluation and leaves the original account intact.
- In **Screens**, choose **Open synced window**. Try VP + TPO or VWAP + delta on the second display. Step the main chart and compare the timestamps.
- Close a position. Replay should pause and the journal should open on that trade. Choose a grade, add confluences and a target, then record why you took it. Jump between **Entry** and **Exit**. Choose **Back to replay** and check the clock.
- Open **Journal** from the right rail. Reopen the trade card and check your notes. Turn off **Open after exit** to keep replay moving while new cards are recorded.
- Close and reopen Toptick. Verify the replay time, trades and drawings.

## Updates and data

Install this version manually from the DMG. **Automatic App Updates** checks the signed Mac release feed daily. Use **Check for App Updates…** for a manual check. Save and quit before accepting a restart. Weekly updates are separate. They run while the app is open and catch up on launch, refreshing NQ one-minute bars delayed at least 24 hours and completed USD news. Reopen an active NQ session to apply downloaded changes. Other markets keep their original history.

A fresh NQ download requests up to 28 recent days. Feed gaps and missing or zero volumes are possible. Results can differ from a broker or another contract roll. NQ trade ticks, depth and historical bid/ask are separate products. MNQ and NQ flow estimates use candles. Signed trades can be imported in **Order Flow → Trades** on MNQ and NQ. Trade notes and drawings stay on this device.

## Report a problem

In the Toptick Discord, use **#bug-reports** with the Mac and topic tags. Include the build, macOS version, instrument, replay date, timezone, timeframe, steps, expected result and what happened. Crop personal information from screenshots.
