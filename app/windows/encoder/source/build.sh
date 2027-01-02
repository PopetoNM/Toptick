#!/bin/bash
# SPDX-License-Identifier: AGPL-3.0-only
# Build the Windows MP4 bridge against the system Media Foundation API.
set -euo pipefail
export LC_ALL=C TZ=UTC SOURCE_DATE_EPOCH=1796083200 ZERO_AR_DATE=1
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
unset CFLAGS CPPFLAGS LDFLAGS CC CXX PKG_CONFIG_PATH CPATH LIBRARY_PATH SDKROOT
source_dir=$(cd "$(dirname "$0")" && pwd -P)
[[ ${2:-windows} == windows ]] || exit 1
jobs=${JOBS:-6}
mkdir -p "${1:?Usage: bash build.sh SCRATCH_DIRECTORY windows}"
cd "$1"
base=$(pwd -P)
case "$base" in *[!A-Za-z0-9_./-]*) echo 'Use a simple build path without spaces.' >&2; exit 1 ;; esac
dir=$(mktemp -d "$base/windows.XXXXXX")
export TMPDIR="$dir/tmp" GIT_CEILING_DIRECTORIES="$dir"
mkdir -p downloads "$TMPDIR"
cd "$dir"
verify() { printf '%s  %s\n' "$1" "$2" | shasum -a 256 -c -; }
tool() {
  local archive="$base/downloads/${1##*/}"
  if [[ ! -f $archive ]]; then
    curl -q --proto '=https' --proto-redir '=https' -fLsS --retry 3 "$1" -o "$archive.part"
    verify "$2" "$archive.part"
    mv "$archive.part" "$archive"
  fi
  verify "$2" "$archive"
}
ffmpeg=ffmpeg-9.1.tar.xz
(cd "$source_dir" && verify 1a4d394ae63d190a526cd052eb4415c156b5c5e2df37efab41a7de0b8fde2433 "$ffmpeg")
tool https://www.nasm.us/pub/nasm/releasebuilds/3.02/nasm-3.02.tar.xz \
  87336eba53b4acfe917424ab5d500d2b0054d9f5148d35c2273ccf2cfb712f0d
tool https://github.com/mstorsjo/llvm-mingw/releases/download/20261215/llvm-mingw-20261215-ucrt-macos-universal.tar.xz \
  b4351e7d29b9b0a706802a29e9006b0c617e06608d8d781d521d463c783bf46c
mkdir toolchain ffmpeg host
tar -xf "$base/downloads/llvm-mingw-20261215-ucrt-macos-universal.tar.xz" --strip-components 1 -C toolchain
tar -xf "$base/downloads/nasm-3.02.tar.xz"
(cd nasm-3.02 && ./configure --prefix="$dir/host" && make -j"$jobs" && make install)
export PATH="$dir/host/bin:$dir/toolchain/bin:$PATH"
tar -xf "$source_dir/$ffmpeg" --strip-components 1 -C ffmpeg
cd ffmpeg
./configure --target-os=mingw32 --arch=x86_64 --enable-cross-compile --cross-prefix=x86_64-w64-mingw32- \
  --disable-pthreads --enable-w32threads --extra-ldflags=-Wl,--no-insert-timestamp \
  --disable-autodetect --disable-network --disable-everything --disable-avdevice \
  --disable-doc --disable-debug --disable-ffplay --disable-ffprobe --disable-shared --enable-static \
  --disable-gpl --disable-nonfree --disable-version3 --enable-mediafoundation \
  --enable-protocol=file,pipe --enable-demuxer=image2pipe,mov,wav --enable-muxer=mp4 \
  --enable-parser=mjpeg,h264 --enable-decoder=mjpeg,pcm_s16le --enable-encoder=h264_mf,aac_mf \
  --enable-filter=scale,aresample
for required in H264_MF_ENCODER AAC_MF_ENCODER MJPEG_DECODER PCM_S16LE_DECODER MP4_MUXER; do
  grep -qx "#define CONFIG_${required} 1" config_components.h
done
if grep -E '^#define CONFIG_.*_(ENCODER|DECODER) 1$' config_components.h | grep -vE ' (CONFIG_(H264_MF_ENCODER|AAC_MF_ENCODER|MJPEG_DECODER|PCM_S16LE_DECODER)) '; then
  echo 'Unexpected codec compiled into the helper' >&2
  exit 1
fi
grep -qx '#define CONFIG_GPL 0' config.h
grep -qx '#define CONFIG_NONFREE 0' config.h
make -j"$jobs" ffmpeg.exe
shasum -a 256 "$dir/ffmpeg/ffmpeg.exe"
