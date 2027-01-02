# Toptick 3.2.47 for Mac

[Download for Apple silicon](https://github.com/PopetoNM/Toptick/releases/download/v3.2.47/Toptick-3.2.47.dmg) · [SHA-256](https://github.com/PopetoNM/Toptick/releases/download/v3.2.47/SHA256SUMS-Mac.txt) · [Application source](https://github.com/PopetoNM/Toptick/releases/download/v3.2.47/Toptick-3.2.47-source.zip) · [Windows Opus source](https://github.com/PopetoNM/Toptick/releases/download/v3.2.47/Toptick-3.2.47-Windows-Opus-source.zip)

Build 67 requires macOS 14 or newer. Mac and Windows Portable include the same 3.2.47 application source. This app is ad hoc signed and has no Apple notarization. macOS may block it. Keep Gatekeeper enabled and follow [Apple’s guidance](https://support.apple.com/en-gb/102445). You can also [build locally](../app/README.md#build-from-a-fresh-extraction).

1. Download the DMG. In Terminal use `shasum -a 256 ~/Downloads/Toptick-3.2.47.dmg` and compare the entire hash with the DMG entry in the checksum list.
2. Open the disk image. Copy the entire **Toptick Personal** folder into `~/Applications/`. Keep any older app in its existing folder. Eject the image and open the copy.
3. Choose **Practice offline** for five generated MNQ and MES days, or [connect your personal data](../app/README.md#use).

## Automatic updates and recovery

App update checks start off. This edition has a [separate signed feed](../personal/Toptick-Mac.xml). The earlier feed stays retired. [Market data](../docs/Replay.md#market-data-and-order-flow) has separate settings.

Quit the app before backing up `~/Library/Containers/local.plamen.Toptick.personal/Data/Library/Application Support/Toptick Personal/`. Toptick Personal 3.2.43, 3.2.44, 3.2.46 and 3.2.47 share this profile. Legacy editions use separate profiles. Keep their applications, history and saves together to revisit older replays.

[Restore older sessions](../docs/Replay.md#restore-an-older-replay) with the optional read-only `ReplayArchive` folder in the Personal profile. Keep the original data and backups. [Reconnect London Strategic Edge](../docs/Replay.md#reconnect-london-strategic-edge) to download new data.

[All downloads](../README.md#download) · [Help](../docs/Help.md) · [Review a trade](../README.md#review-a-trade)
