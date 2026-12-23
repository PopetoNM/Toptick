# Toptick for Mac

Toptick is a trading simulator for replaying historical markets, practicing entries and exits, and studying volume profiles and order flow. It runs on Apple silicon Macs with macOS 14 or newer.

**[Download Toptick 3.2.5 for Mac](https://github.com/PopetoNM/Toptick/releases/download/v3.2.5/Toptick-3.2.5.dmg) · [Checksum file](https://github.com/PopetoNM/Toptick/releases/download/v3.2.5/Toptick-3.2.5.dmg.sha256) · [Release notes](https://github.com/PopetoNM/Toptick/releases/tag/v3.2.5)**

**Mac test build 25 · about 1.8 GB.** This download is locally signed and has no Apple notarization. Gatekeeper rejects this local signature by default. Review the steps below before installing. The older 3.1.1 and 3.1.2 builds remain on hold.

## Install the Mac test build

1. Check **Apple menu → About This Mac** for an Apple M-series chip and macOS 14 or newer. Allow at least 5 GB of free space.
2. Save the DMG and checksum file above in Downloads. In Terminal, verify the download before opening it with `cd ~/Downloads && shasum -a 256 -c Toptick-3.2.5.dmg.sha256`. Check for `Toptick-3.2.5.dmg: OK`. Stop if verification fails.
3. Save your work and quit Toptick. Double-click the DMG. Drag **Toptick** onto **Applications**. If updating, replace the copy in the same Applications folder. Eject the image and launch the installed copy.
4. This test build has a local signature and lacks Apple notarization. If macOS cannot verify the developer and you trust this copy, use **System Settings → Privacy & Security → Open Anyway** after the first launch attempt. Authenticate and confirm Toptick. A new build may require another approval. Leave Gatekeeper enabled. Stop on a damage, tampering or malware warning. [Apple’s instructions](https://support.apple.com/en-gb/102445)
5. In **Toptick → About Toptick**, check the version. Keep only one copy running.

DMG SHA-256

`8d42ecec213933596d8ae6fd1f555a3b01be845c891bac963e6f3a751c396a5b`

## Review a trade

1. Close a simulated position. When you’re flat, replay pauses and the journal opens. **Journal** on the right also lets you choose a session and browse trade cards in entry order. Partial exits have their own cards.
2. Select **Open chart** and **Fit**. Compare the entry and exit with your drawings, timeframe and colours. Jump between **Entry** and **Exit** without moving the replay clock.
3. Check any suggested liquidity target or confluence against your plan. For example, an exit near a marked equal high can suggest **EQH**. Remove an incorrect match and use **+ Add** for your own checklist items.
4. Record your grade, execution score, reasoning and notes. Reopen the trade after a restart to check your changes. To keep replay moving when you close a position, switch off **Journal → Open after exit**.

## Make a trade video

1. Open **Journal**, select a trade and click **Create video**. Pick square, story or widescreen.
2. Keep the plain background, drop in a photo or video, or open **Car edits**. Choose a brand and click a model for one shot or **Use all four** for a sequence.
3. **Chart & colour** starts with the entry chart. Check the timeframe, try **White line** to trace closing prices and switch off **Show net P&L** to hide the cash result. The symbol, date, fill prices and size remain visible.
4. Open **Music** to preview 30 original clips, load an audio file or leave the video silent. Choose **Beat cuts** with an included track to sync the transitions. A background video is muted unless you select **Use video soundtrack**.
5. Choose 6, 9 or 12 seconds, adjust the start time and volume, then press play. **Export MP4** saves a 24 fps movie. **Save PNG** saves the last frame. Toptick processes the media on your Mac and leaves journal notes out of the export.

The chart uses the recorded timeframe and colours when available. Change the interval in the editor without changing your replay. Entry and exit mark simulated fills. The chart stops at the exit. Trades without enough price history show the recorded fills only.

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
- Close and reopen Toptick. Verify the replay time, trades and drawings.

## Updates and data

Install the DMG once. **Toptick → Automatic App Updates** checks for signed releases daily while Toptick runs. A checkmark enables background downloads. A dash means checks only. Select the item to enable downloads. If an update is ready, the Toptick menu shows the pending version. Quit normally after your replay and reopen Toptick to finish. You can also choose **Check for App Updates…** to install an available version sooner.

For eligible versions, Toptick downloads a small patch. If the patch cannot be applied, Sparkle can download the complete installer. Keep at least 5 GB free and run Toptick from a writable Applications folder. macOS may ask you to authorize the update or approve the new build. If the update fails, check the installed version in **About Toptick** and use the verified DMG above. Keep your saved sessions in place.

Weekly updates are separate. They run while the app is open and catch up on launch, refreshing NQ one-minute bars delayed at least 24 hours and completed USD news. Reopen an active NQ session to apply downloaded changes. Other markets keep their original history.

A fresh NQ download requests up to 28 recent days. Feed gaps and missing or zero volumes are possible. Results can differ from a broker or another contract roll. NQ trade ticks, depth and historical bid/ask are separate products. MNQ and NQ flow estimates use candles. Signed trades can be imported in **Order Flow → Trades** on MNQ and NQ. Trade notes and drawings stay on this device.

## Report a problem

In the Toptick Discord, use **#bug-reports** with the Mac and topic tags. Include the build, macOS version, instrument, replay date, timezone, timeframe, steps, expected result and what happened. Crop personal information from screenshots.

## Credits

The car edits use 40 photographs from Wikimedia Commons. [See each photographer, source and licence](https://github.com/PopetoNM/Toptick/releases/download/v3.2.5/Car-Credits.txt). Photos may be resized, cropped, shaded or animated. Keep the credits with any shared edits and apply the corresponding ShareAlike terms where required. The 30 included music clips are original Toptick instrumentals you can use in your videos.
