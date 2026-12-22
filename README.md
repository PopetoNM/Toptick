# Toptick for Mac

Toptick is a trading simulator for replaying historical markets, practicing entries and exits, and studying volume profiles and order flow. It runs on Apple silicon Macs with macOS 14 or newer.

**[Mac releases](https://github.com/PopetoNM/Toptick/releases) · [3.1.2 release notes and files](https://github.com/PopetoNM/Toptick/releases/tag/v3.1.2)**  
The Mac disk image is about 1.8 GB and includes the replay library. Anyone can download it without signing in to GitHub.

> **Installation is on hold.** Gatekeeper rejected versions 3.1.1 and 3.1.2. They lack Apple Developer ID signing and notarization. Please wait for a signed and notarized release before installing. Keep macOS security settings enabled.

## Install or update after the announcement

1. Open **Apple menu → About This Mac**. Look for an Apple M-series chip. Allow at least 5 GB of free space.
2. Save your work and quit Toptick. In **Releases**, find the version marked ready for testing. Under **Assets**, download the matching **Toptick DMG** and **SHA256SUMS** into Downloads. Skip the source code archives.
3. In Terminal, run `cd ~/Downloads && shasum -a 256 -c SHA256SUMS`. Check that it prints the announced DMG filename and **OK**. Stop if the filename or checksum differs.
4. Double-click the DMG. Drag **Toptick** onto **Applications**. If updating, choose **Replace**. If an earlier installation lives in your own Applications folder, replace that copy in place. Keep only one version open at a time.
5. Eject the disk image in Finder. Open Toptick from **Applications**. In **Toptick → About Toptick**, check the version.

If macOS blocks launch, stop and post your macOS version, Toptick version and the exact warning in **#mac-testing**.

## Try a replay

- Open **Sessions → New session**. Pick **Classic** for unrestricted practice or **Prop challenge** for a simulated evaluation.
- Select **MNQ + MES** for the bundled micro contracts. The historical Alltra candles are synthetic. For a first check, try December 7, 2026 at 09:29 New York time.
- For full-size **NQ**, open **Toptick → Market Data Updates…** and wait for the NQ minute count. Select **Check now** if needed, then create an NQ session on a date in that range. One NQ contract is $20 per point and $5 per tick. Review fees and size limits before starting.
- Press **Space** to play or pause and **→** to advance a bar. Try a simulated market sell while paused. Click **×** on the entry line to close it. Drag TP or SL to change an exit.
- For ICT, draw a line while holding **Shift**, edit its text and test the left entry handle on a position drawing. For Order Flow, compare the developing VP and TPO in two chart panes. Try the lightning bolt for USD news. Actual values appear at release time.
- Close and reopen Toptick. Verify the replay time, trades and drawings.

## Updates and data

**Automatic App Updates** checks the signed Mac release feed daily. Use **Check for App Updates…** for a manual check. Save and quit before accepting a restart. Weekly updates are separate. They run while the app is open and catch up on launch, refreshing NQ one-minute bars delayed at least 24 hours and completed USD news. Reopen an active NQ session to apply downloaded changes. Other markets keep their original history.

A fresh NQ download requests up to 28 recent days. Feed gaps and missing or zero volumes are possible. Results can differ from a broker or another contract roll. NQ trade ticks, depth and historical bid/ask are separate products. The MNQ flow estimate uses candles. Signed trade imports remain available in **Order Flow → Trades** on MNQ.

## Report a problem

In the Toptick Discord, use **#bug-reports** with the Mac and topic tags. Include the build, macOS version, instrument, replay date, timezone, timeframe, steps, expected result and what happened. Crop personal information from screenshots.
