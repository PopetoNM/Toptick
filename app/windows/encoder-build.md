# MP4 export and playback on Windows

Toptick uses a separate, replaceable FFmpeg 9.1 process to read the editor's JPEG and PCM frames, ask Windows Media Foundation for H.264 and AAC and write an MP4. The only configured video and audio encoders are `h264_mf` and `aac_mf`. The process accepts only local file and pipe protocols. Windows N may require Microsoft's optional Media Feature Pack. On Mac the app uses AVFoundation directly.

The Windows helper is built under LGPL-2.1-or-later with GPL, version 3 and nonfree options disabled. The original source, exact configuration, build script, toolchain notices and license ship under `resources/tools`. The separate DLL for playback uses Electron's Chromium configuration. Its [source and build instructions](../upstream/SOURCES.md) accompany each build. Operating system codecs and any rights required for a particular use or territory are separate.

## Rebuild

From the extracted source on Apple silicon macOS with Command Line Tools installed, run the following. Build tools are downloaded by pinned digest. The FFmpeg source is included. The build uses approximately 1.5 GiB of scratch space.

    bash scripts/build-encoder.sh
    (cd windows/encoder && shasum -a 256 -c SHA256SUMS)

To reproduce from the installed helper directory use [its local guide](encoder/FFmpeg-README.txt). To use your own build, close Toptick and replace the tool in a writable installation. To package a modified version update the affected hashes in windows/encoder/SHA256SUMS, the digest in windows/runtime.mjs and the source inventory at the project root. Retain the matching source and notices.

## Native validation

On Windows set TOPTICK_FFMPEG to the built helper, TOPTICK_TEST_FFMPEG and TOPTICK_FFPROBE to independent local test tools, and TOPTICK_MOVIE_MATRIX to 1. Run the command below. The matrix decodes every frame and checks both channels on six-, nine- and twelve-second clips at three aspect ratios, with and without audio. The tests on macOS substitute a local encoder for Media Foundation and exercise host I/O, cancellation and file validation only.

    node --test --test-concurrency=1 windows/test/movie-ffmpeg.test.cjs
