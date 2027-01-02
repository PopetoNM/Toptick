# Upstream source inventory

The archive manifest records the SHA-256 of each input in this kit. Dependency locks preserve npm integrity values. Keep third-party licenses and notices, including the ones in the original archives. The repository name, git revision or release tag identifies the source.

| Component | Origin | Included |
|---|---|---|
| PineTS 0.13.1 | [LuxAlgo/PineTS](https://github.com/LuxAlgo/PineTS/tree/100357e4297209e4693a75b3f56005ce6a73b259) | pinets source, scripts, rollup config, TypeScript config, license and lockfile. Omitted upstream market test fixtures and generated outputs. |
| Acorn 8.16.0 in PineTS | [acornjs/acorn](https://github.com/acornjs/acorn/tree/610d62d8f9cf44ca0e70c516b40c92452235c81b) | acorn.tar.gz |
| Acorn Walk 8.3.5 | [acornjs/acorn](https://github.com/acornjs/acorn/tree/e4baf9eebe3dd9b2df6ccdfa2127ebfb423b2b8d) | acorn-walk.tar.gz |
| Astring 1.9.0 | [davidbonnet/astring](https://github.com/davidbonnet/astring/tree/96dfb2b347fc7e4f359b26579198097b9f0b1256) | astring.tar.gz |
| Lightweight Charts 5.0.9 | [TradingView](https://github.com/tradingview/lightweight-charts/tree/fdef142aa380b61ff05e0f55bd61367d7d1e53b9) | lightweight-charts.tar.gz |
| Fancy Canvas 2.1.0 | [TradingView](https://github.com/tradingview/fancy-canvas/tree/7ece7601f05b624496f485cee65789ad691427df) | fancy-canvas.tar.gz |
| Lucide 1.93.0 | [Lucide](https://github.com/lucide-icons/lucide/tree/1.93.0) | lucide.tar.gz |
| Sparkle 2.11.0 | [Sparkle](https://github.com/sparkle-project/Sparkle/tree/2.11.0) | sparkle.tar.gz, including upstream tests. The build downloads the pinned framework with its license. |
| Inter variable | [Inter](https://github.com/rsms/inter) | Fontsource 5.2.6 under OFL. Unmodified Latin WOFF2 fetched by npm, authors and terms in application credits. |
| Electron 45.8.2 | [Electron](https://github.com/electron/electron/tree/v45.8.2) | The build fetches the upstream Windows x64 runtime checked against Electron's own digest. Keep LICENSE and LICENSES.chromium.html beside Toptick.exe. See the separate DLL below. |
| Standalone FFmpeg 9.1 with Media Foundation | [Encoder instructions](../windows/encoder-build.md) | Source, exact build script and notices in windows/encoder. No encoder executable in this source archive. |

## PineTS verification

From the project root run the following. The two browser files must match for this version. The SHA-256 of both is f29af2aa1e07416707444c161ea622318a21a2b5e3573a5d270bb163d5663b7c. The 441 original source map inputs are recorded in pine-sources.json. The three generated parser modules are also supplied under parser-build. Their editable upstream sources and build scripts are in the Acorn, Acorn Walk and Astring archives above. The application lock has Acorn 8.19.2 as well. Use the nested lock for this comparison.

    npm ci --ignore-scripts
    npm --prefix upstream/pinets ci --ignore-scripts
    npm --prefix upstream/pinets run build:prod:browser-es
    cmp upstream/pinets/dist/pinets.min.browser.es.js node_modules/pinets/dist/pinets.min.browser.es.js

## Windows playback library

Electron's replaceable ffmpeg.dll is separate from the command-line encoder. Electron 45.8.2 DEPS pins Chromium 156.0.8078.159. That [Chromium DEPS](https://chromium.googlesource.com/chromium/src/+/refs/tags/156.0.8078.159/DEPS) pins [FFmpeg](https://chromium.googlesource.com/chromium/third_party/ffmpeg/+/9db86ce5b5b454dfc96c435f9f0723012980c37f). The electron-ffmpeg folder contains those dependency records, the original Chromium FFmpeg archive, all nine Electron patches with order, GN arguments and Electron notices. The FFmpeg tree contains its LGPL terms, generated configs and BUILD.gn. The [separate Windows x64 playback archive](https://github.com/electron/electron/releases/download/v45.8.2/ffmpeg-v45.8.2-win32-x64.zip) has SHA-256 4b751554d9d914290c8292622df5997cfa8fd5055b63d1704b601bcf051418f1. The DLL has SHA-256 22996d33741bc8eeea2417d739d22b73fe810647303c14b5843196268c8ba4d7. The staging script excludes Electron's stock playback library. Copy and replace the separate library under the LGPL 2.1 or later terms supplied in the source tarball and windows/encoder/FFmpeg-LICENSE.txt.

To prepare a standalone source tree for review, from upstream/electron-ffmpeg run

    mkdir ffmpeg
    tar xzf chromium-ffmpeg.tar.gz -C ffmpeg
    while read -r patch; do (cd ffmpeg && git apply "../patches/ffmpeg/$patch") || exit 1; done < patches/ffmpeg/.patches

For building, use the [Electron Windows instructions](https://github.com/electron/electron/blob/v45.8.2/docs/development/build-instructions-windows.md) and [full build steps](https://github.com/electron/electron/blob/v45.8.2/docs/development/build-instructions-gn.md) at v45.8.2 with depot_tools, the Windows SDK and Visual Studio. Use gclient sync with the pinned Electron checkout and the patch hooks once. Verify the resulting src/third_party/ffmpeg against the prepared tree. From src run

    gn gen out/FFmpeg --args='import("//electron/build/args/ffmpeg.gn")'
    autoninja -C out/FFmpeg ffmpeg

Use GN's quoted import path syntax in the args file. The ffmpeg.gn build uses is_component_ffmpeg=true, ffmpeg_branding="Chromium" and proprietary_codecs=false. Close the app and replace ffmpeg.dll in a writable copy beside Toptick.exe to test a modified compatible DLL. No license here restricts modification or reverse engineering for debugging such changes. A later update can replace the DLL. Patch application was tested. Building the DLL and comparing it on Windows remain outstanding.
