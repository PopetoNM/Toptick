# Toptick 3.1.2 for Mac

Private tester build 16 · Apple silicon · macOS 14 or newer

## Install or update

1. Open **Apple menu → About This Mac**. Look for an Apple M-series chip. Allow at least 5 GB of free space.
2. Save your work and quit Toptick. Download **Toptick-3.1.2.dmg** using the link in **#mac-testing**. The download is about 1.8 GB. A large-file notice from Drive means it couldn't scan the whole file.
3. Check that the filename and SHA-256 match the announcement. In Terminal, run `shasum -a 256 ~/Downloads/Toptick-3.1.2.dmg`. Stop if the checksum differs.
4. Double-click the DMG. Drag **Toptick** onto **Applications**. If updating, choose **Replace**. If an earlier installation lives in your own Applications folder, replace that copy in place. Keep only one version open at a time.
5. Eject the disk image in Finder. Open Toptick from **Applications**. In **Toptick → About Toptick**, check the version.

Apple hasn't notarized this test build. macOS may block opening it. If that happens, report your macOS version and the exact message in **#mac-testing**. No security settings need to be disabled.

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

Use **#bug-reports** with the Mac and topic tags. Include the build, macOS version, instrument, replay date, timezone, timeframe, steps, expected result and what happened. Crop personal information from screenshots. Please keep tester links inside this server.
