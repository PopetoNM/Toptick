# Install Toptick on Mac

**[Download the Mac DMG · 1.83 GB](https://github.com/PopetoNM/Toptick/releases/download/v3.2.24/Toptick-3.2.24.dmg)** · [SHA-256 checksum](https://github.com/PopetoNM/Toptick/releases/download/v3.2.24/Toptick-3.2.24.dmg.sha256) · [Release notes](https://github.com/PopetoNM/Toptick/releases/tag/v3.2.24)

**3.2.24 · Build 44** requires an Apple silicon Mac, macOS 14 or newer and 5 GB of free space. Check **Apple menu → About This Mac** for an Apple M-series chip. Intel Macs are unsupported.

## Installation

1. Download the DMG and checksum above into **Downloads**. Leave both filenames unchanged.
2. Open **Terminal** and run the following command.

   ```sh
   cd ~/Downloads && shasum -a 256 -c Toptick-3.2.24.dmg.sha256
   ```

   Continue only if you see `Toptick-3.2.24.dmg: OK`. If verification fails, discard the incomplete download and get both files again.
3. Save your work and quit Toptick. Double-click the DMG, then drag **Toptick** onto **Applications**. When upgrading, replace the copy in the same Applications folder.
4. Eject the disk image and launch **Toptick** from Applications. Verify the version under **Toptick → About Toptick**.
5. [Start your first replay](../README.md#try-a-replay).

### If macOS cannot verify the developer

This build is locally signed and lacks Apple notarization. If you have verified the download and trust its source, try opening it once, then go to **System Settings → Privacy & Security → Open Anyway**. Authenticate and confirm Toptick. Leave Gatekeeper enabled.

Stop if macOS reports damage, tampering or malware. [Apple’s guidance for downloaded apps](https://support.apple.com/en-gb/102445)

<details>
<summary>Expected DMG SHA-256</summary>

`b351e261c7d692fe99e2ddb3b2ecf0bf4232f336709ad187e10660dbcd4aac93`

</details>

## Automatic updates and recovery

Open **Toptick → Automatic App Updates**. A checkmark enables automatic downloads. A dash means daily checks only. Select the item to enable downloads. Use **Check for App Updates…** to check immediately.

When the update is ready, quit normally, let installation finish and reopen Toptick. Run the app from a writable Applications folder. From 3.2.23, the patch for this build is about 41 KB. If the patch fails, the updater can download the full installer.

If an update stalls, check **About Toptick** before retrying. [Look up a TT error code](../docs/Help.md#update-error-codes) or reinstall using the verified DMG above. Keep your saved sessions in place.

## Updates and data

App updates and market downloads have separate controls. **Toptick → Market Data Updates…** manages delayed NQ minutes and completed USD news. [See data sources and limitations](../docs/Replay.md#market-data-and-order-flow).

## Drawings and post-exit replay

Open **Journal**, choose a trade and compare **Original** with **Latest**. Use **After exit** to review later candles without changing your recorded result. [See the trade review](../README.md#review-a-trade).
