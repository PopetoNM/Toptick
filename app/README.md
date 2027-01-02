# Toptick 3.2.46

An independent desktop simulator by Plamen for replay, drawings, indicators, simulated trading, prop challenges, journaling, linked charts, images and video. Unaffiliated with TopTick.io and TopTick.com. No brokerage connection, real orders, login or paid plan is needed to practice offline. Licensed under [GNU AGPL v3 only](LICENSE), with [separate terms for media and dependencies](NOTICE.md). No warranty. No price archive, order book, news snapshot or shared access key is included.

## Use

- On first launch choose **Practice offline** for five paired, generated MNQ and MES days. They are labeled on the chart and use separate session IDs.
- For real history choose **Get free key**, then **Enter key**. Use a personal [London Strategic Edge](https://londonstrategicedge.com/docs/data-access) Global Markets account. Credentials stay in Mac Keychain or Windows account encryption. Choose the date, download the week, then select **Use MNQ + MES**. **Save all weeks** prioritizes the selected week and resumes while open. The requested range is 5 May 2019 through 21 December 2026. Data availability varies. A full backfill can take weeks under [provider quotas](https://londonstrategicedge.com/docs/download-limits). Unavailable weeks are reported. Do not mix the resulting candles with the old archive.
- These are one-second OHLC candles with volume. The separate NQ replay uses individual trades. The free account advertises up to ten years of candles and five years of ticks. Global Markets produces its own prices. They can differ from official CME data, historical roll choices and older replays. Use signed trade imports for reported sides. Tick-rule estimates remain labeled.
- **Settings → Updates** controls weekly NQ minute and US calendar checks. **Settings → Markets** offers ES and NQ downloads. Manual refresh and weekly checks use the same key. Previously saved full-size prices keep their source label and cutoff. New calendar data replaces the previous snapshot on successful validation. Impacts are estimates. Consensus is preferred over forecast. The personal edition cannot reconstruct an old journal's exact prices without its original licensed data.
- **Settings → Markets → Forex & Bitcoin** accepts one or more authorized UTF-8 minute CSV, TXT or TSV files per symbol. Times without offsets are UTC. Use time,open,high,low,close,volume. For Binance BTCUSDT spot, also supply taker_buy_base_volume,trades or import raw 12-column minute klines. Conflicting duplicates cancel the import. Reopen an existing replay to load the expanded window.
- [Personal data licence](https://londonstrategicedge.com/licence.md) allows a locally run tool using each person's own key. Do not redistribute exports, shared caches, resampled candles or sample rows. Do not host this service for other users. Individual charts and results need the credit “Data: London Strategic Edge”. Company, hosted and commercial use need separate review. Check rights for your imports too.
- **Data & controls** opens software notices and the chart-provider link. In the trade editor choose **Credits** for PNG or MP4 attribution. Keep photo credits and ShareAlike terms. See [media terms](media/REEL-NOTICES.md). Use audio you have rights to synchronize and publish. The 30 original tracks are [CC BY 4.0](licenses/CC-BY-4.0.txt). The editor supplies attribution for the chosen track. Custom audio remains yours to clear.

## Previous sessions and LSE status

Personal profiles are separate from builds with embedded data. To migrate, quit both copies and back up both profiles first. Only use an archive you are authorized to keep. Preserve the original calendar and source IDs. LSE, practice and CSV data cannot reproduce a different feed's candles.

- On macOS, the Personal profile is `~/Library/Containers/local.plamen.Toptick.personal/Data/Library/Application Support/Toptick Personal`. Sessions live directly in this folder.
- Windows Setup and Portable use `%APPDATA%\Toptick Personal`. Sessions live in the `Replays` subfolder.
- For a transfer on the same operating system, use an empty profile. Copy `sessions.json`, `previous.json` and your existing `Weekly` and `Trades` folders into the sessions folder. Never overwrite another profile's saves or copy a key file. For a profile that already has sessions, keep the snapshots separate. Mac and Windows use different weekly cache formats. Keep those caches on their original platform.
- Put the matching unpacked `History` and optional `Markets` folders in `ReplayArchive` directly under the Personal profile. Keep the indexes, hourly files and daily folders intact. Use a matching original archive for each session. These local files stay outside app updates. Toptick opens them read-only and refuses overlapping CSV markets. If a local CSV index cannot be read, the affected symbol stays unavailable. Verify your sessions and drawings before retiring an older copy.
- In **MNQ + MES history**, choose **Enter key** or **Change key**. On a Mac with a previous key, **Use previous key** requests permission to reuse it. Connection checks use the provider's [usage endpoint](https://londonstrategicedge.com/docs/api-usage/). The saved day counters here cover LSE downloads only. No market data or credentials are bundled.

## Charts and trade review

- Search 20 curated light and dark chart templates in **Chart settings → Template**. Choose **Save as…** to reuse your own settings.
- Under **Appearance → Journal → Charts**, choose **Follow chart** to match the chart colors, or select a fixed light or dark preview.
- Open **Analytics** to review closed trades, fees, profit factor and peak-to-trough drawdown by quote currency.
- On a simulated position, choose **Add partial exits** to set targets for closing portions of the position at different prices.
- **Indicators → Price action → News / Data Wick** shows only release highs and lows. Each line ends at its first later touch or sweep. Removing the study turns off the optional automatic wick. Calendar pins remain independent.

## Build from a fresh extraction

Build host used for both platforms is Apple silicon macOS 14+ with Xcode Command Line Tools, Node 22.22.3, npm and Python 3. The first dependency install requires internet. Use a clean folder and a disposable OS account for launch tests. This version uses separate profiles, storage and personal update channels. Keep your older app and its saves intact. On Mac use a separate folder if an existing copy is named Toptick.app. Earlier saved sessions can depend on absent archives.

    shasum -a 256 -c SHA256SUMS
    npm ci --ignore-scripts --no-audit --no-fund
    npm test
    npm run package
    codesign --verify --deep --strict build/personal/Toptick.app

The Mac package is locally signed. The build downloads and checks Sparkle. Keep your own local builds separate from releases. No developer certificate, notarization or deployment is included. For separate Swift fixtures run bash scripts/test-lse.sh and bash scripts/test-weekly.sh.

Windows x64 packaging uses the Studio tree produced by the Mac step. Run the following in the same folder. The export helper builds from the included sources and verifies against the reference SHA-256. Its Windows system encoders require Media Foundation. On Windows N, install the Media Feature Pack in Optional features before exporting. The playback archive and its extracted library are both verified. Imported video support depends on the platform. For Windows backgrounds use WebM with VP8 or VP9 and Opus when a phone MP4 does not play. MP4 export is independent of the import decoder. It fetches pinned build tools and needs free temporary space. Use NSIS 3.13 and 7-Zip with makensis and 7zz on PATH for the last two commands.

    npm --prefix windows ci --ignore-scripts --no-audit --no-fund
    bash scripts/build-encoder.sh
    npm --prefix windows test
    npm --prefix windows run stage
    npm --prefix windows run verify
    python3 windows/personal-portable.py
    npm --prefix windows run setup
    npm --prefix windows run verify:setup

Outputs are in build/personal. Portable is a complete archive. Extract the entire folder and run Toptick.exe inside it. The optional Go update launcher is source only. Its build script requires a current signed Toptick-Portable.json receipt in build/windows-portable and Go 1.27.5. No unrelated release receipt or signing secrets are supplied. Standard installation, standalone Portable, this source build and the encoder do not require a launcher receipt. Maintainers of forks must use their own identifiers, signing keys and update endpoints before deploying.

## Source and updates

**Data & controls → Show source code** reveals the ZIP inside the installed app. Copy it to a writable folder and extract it. It is also available at `Contents/Resources/Toptick-source.zip` on Mac and `resources/app/Toptick-source.zip` on Windows. The reviewed source inventory is in SHA256SUMS. The build refuses unreviewed changes to that inventory's inputs. For a fork, review changes and add any new build inputs to SHA256SUMS before updating its hashes. Use `python3 scripts/source.py` for the source ZIP alone. Keep the ZIP and its checksum beside any permitted download, free to recipients.

The updater is included. Checks for new app versions default to off in this source build. Its signed feeds under `personal/` are separate from older releases. Official builds use the publisher’s feeds. That setting is independent of personal market updates. Windows Setup and the optional launcher accept only personal channel receipts. For a fork, configure your own URLs, identifiers, signing keys and feeds. Never commit secrets, signing material or a user's files. Rebuild both platforms from the same source.

## Distribution

Read [NOTICE](NOTICE.md), the [component inventory](dependencies.cdx.json), [upstream sources](upstream/SOURCES.md), [media terms](media/REEL-NOTICES.md) and [encoder notes](windows/encoder-build.md). Retain third-party notices and dates of modifications. Provide complete corresponding source with compiled versions and a prominent source offer to remote users of a modified network service as required by the AGPL. The software license does not grant market data, trademark or third-party patent rights. The source archive includes encoder sources and excludes compiled programs. Check codec obligations before distributing binaries in each territory.
