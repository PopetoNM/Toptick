Toptick 3.2.45 for Windows x64  |  Playback source supplement

Keep this file beside the Toptick application source and Windows downloads.
The separate FFmpeg playback DLL links Chromium's copy of Opus. The
Toptick source package contains Chromium and Electron revision records,
FFmpeg sources, patches, GN arguments and rebuild steps in upstream/SOURCES.md.
In the pinned Chromium 156.0.8078.159 source tree the directory here named
opus corresponds to src/third_party/opus. Use that checkout with Electron
v45.8.2. Perform gclient sync first. Compare the GN inputs with this copy,
then follow the GN and autoninja commands in the application source kit.

This copy is based on upstream 55513e81d8f606bd75d0ff773d2144e5f2a732f5.
The Chromium changes are listed in opus/README.chromium. The build files
and source code in this archive are unmodified. Documentation and training
datasets and notebooks outside the GN build have been omitted. The license
and patent information are in opus/src/COPYING. See CHROMIUM-LICENSE for
Chromium's own files. All included files retain their original terms.
The compiled app contains the Opus notice in LICENSES.chromium.html.

https://chromium.googlesource.com/chromium/src/+/refs/tags/156.0.8078.159/third_party/opus/
https://chromium.googlesource.com/chromium/src/+/refs/tags/156.0.8078.159/LICENSE
