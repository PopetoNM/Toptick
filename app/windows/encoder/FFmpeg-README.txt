Toptick · Windows MP4 export

This separate FFmpeg 9.1 program is free software under the GNU Lesser
General Public License, version 2.1 or later. Copyright © 2000–2026 the
FFmpeg developers. No warranty. See FFmpeg-LICENSE.txt for the terms.
The unmodified FFmpeg source archive contains the copyright, license
and contributor records, including the Independent JPEG Group notices.
This software is based in part on the work of the Independent JPEG Group.

The executable accepts JPEG frames, a local MP4 and stereo PCM. It uses
Microsoft Media Foundation on the local PC to encode H.264 and AAC.
No x264 library, native FFmpeg AAC encoder, network protocol or GPL or
nonfree build option is enabled. Windows N users may need the optional
Media Feature Pack. Operating system features have separate terms.

The complete source code and build script are in source/. You may modify,
rebuild, replace and debug the library and command-line program in a
writable copy. This notice does not restrict reverse engineering for
debugging modifications. The build script is covered by Toptick's AGPL
grant. The FFmpeg code and binaries retain their own license.
https://ffmpeg.org/releases/ffmpeg-9.1.tar.xz
https://ffmpeg.org/legal.html

For the separate Electron playback library see the accompanying
Toptick-source.zip, upstream/SOURCES.md and upstream/electron-ffmpeg/.

Toolchain runtime notices are in LLVM-LICENSE.txt and MinGW-w64-LICENSE.txt.
LLVM-MinGW 20261215 uses Clang 23.1.8 and the Windows Universal C Runtime.
https://github.com/mstorsjo/llvm-mingw/tree/20261215
https://github.com/llvm/llvm-project/tree/8bd1f7f0e77138b8a5a310dd1d74e74510aa32a3
https://github.com/mingw-w64/mingw-w64/tree/6bbf64ca2c67b4571e8bd46024f6cdfe2f9c4875

Rebuilding from this folder

On Apple silicon macOS with Apple Command Line Tools installed, run

    shasum -a 256 -c SHA256SUMS
    scratch=$(mktemp -d /tmp/toptick-encoder.XXXXXX)
    bash source/build.sh "$scratch" windows
    cmp ffmpeg.exe "$scratch"/windows.*/ffmpeg/ffmpeg.exe

The first command verifies the supplied files including the original binary.
The script builds in a fresh directory, prints the result's SHA-256 and path,
and installs nothing system-wide. It checks all inputs by SHA-256 and obtains
only build tools (LLVM-MinGW and NASM) over HTTPS. For an offline
rebuild, put their original archives named as in the script in the scratch
directory's downloads subfolder first. Allow about 1.5 GiB of scratch space.

All compiler and codec switches are in source/build.sh. To build modified
source, unpack the relevant archive, edit, repack with a single top-level
directory and update the corresponding hash in your copy of build.sh.
The original binary comparison is only for an unmodified rebuild. To use
a rebuilt executable, close Toptick and replace resources/tools/ffmpeg.exe
in a writable copy of the application. An app update can replace it again.
