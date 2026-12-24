# Toptick for Mac

**[Download the Mac DMG · 1.83 GB](https://github.com/PopetoNM/Toptick/releases/download/v3.2.10/Toptick-3.2.10.dmg)**

Apple silicon · macOS 14 or newer · 3.2.10

[Checksum](https://github.com/PopetoNM/Toptick/releases/download/v3.2.10/Toptick-3.2.10.dmg.sha256) · [Release notes](https://github.com/PopetoNM/Toptick/releases/tag/v3.2.10) · [First replay](../README.md#try-a-replay)

## Installation

Build 30 is locally signed and lacks Apple notarization. Gatekeeper may prompt for approval on first launch.

1. Check **Apple menu → About This Mac** for an Apple M-series chip and macOS 14 or newer. Allow at least 5 GB of free space.
2. Save the DMG and checksum file above in Downloads. In Terminal, verify the download before opening it with `cd ~/Downloads && shasum -a 256 -c Toptick-3.2.10.dmg.sha256`. Check for `Toptick-3.2.10.dmg: OK`. Stop if verification fails.
3. Save your work and quit Toptick. Double-click the DMG. Drag **Toptick** onto **Applications**. If updating, replace the copy in the same Applications folder. Eject the image and launch the installed copy.
4. This test build has a local signature and lacks Apple notarization. If macOS cannot verify the developer and you trust this copy, use **System Settings → Privacy & Security → Open Anyway** after the first launch attempt. Authenticate and confirm Toptick. A new build may require another approval. Leave Gatekeeper enabled. Stop on a damage, tampering or malware warning. [Apple’s instructions](https://support.apple.com/en-gb/102445)
5. In **Toptick → About Toptick**, check the version. Keep only one copy running.

DMG SHA-256

`5b0a47ed240bd943b9ed876ae3fb46397ecc19ed22fd137d13000667127c3ab0`

## New indicators

Open **Indicators → Price action** on an MNQ or MES replay. Select **SMT Divergence** to compare the two contracts even if only one chart is open. The label names the contract that broke the level. The default **Sweep + reclaim** matches the journal rule. **Confirmed swings** waits for the next candle to close. In the synced window, select **SMT divergence** to use that screen’s interval.

The same category includes **Fair Value Gaps** with a dashed midpoint, **Liquidity Sweeps** and **CISD**. Find **Supertrend** and **Stochastic RSI** under **Technicals**. The new studies are optional and your existing chart layout is preserved.

## Updates and data

Install the DMG once. **Toptick → Automatic App Updates** checks for signed releases daily while Toptick runs. A checkmark enables background downloads. A dash means checks only. Select the item to enable downloads. If an update is ready, the Toptick menu shows the pending version. Quit normally after your replay and reopen Toptick to finish. You can also choose **Check for App Updates…** to install an available version sooner.

From 3.2.9, the patch for this build is about 60 KB. If the patch cannot be applied, Sparkle can download the complete installer. Keep at least 5 GB free and run Toptick from a writable Applications folder. macOS may ask you to authorize the update or approve the new build. If the update fails, check the installed version in **About Toptick** and use the verified DMG above. Keep your saved sessions in place.

Weekly updates are separate. They run while the app is open and catch up on launch, refreshing NQ one-minute bars delayed at least 24 hours and completed USD news. Reopen an active NQ session to apply downloaded changes. Other markets keep their original history.

A fresh NQ minute download requests up to 28 recent days. Feed gaps and missing or zero volumes are possible. Results can differ from a broker or another contract roll. For continuous NQ ticks, connect your own London Strategic Edge key in **Market Data Updates**. Toptick checks for those ticks weekly and keeps them separate from the delayed minute bars. Tick direction is estimated. This feed has no CME order book or historical bid/ask quotes. Signed trades can be imported in **Order Flow → Trades** on MNQ and NQ. Trade notes and drawings stay on this device.
