# Release checks for 3.2.47

The three manual workflows run without repository write access. They use the SHA-256 values recorded here. Run them on a trusted commit with the corresponding application tree.

- **Verify public Toptick downloads** downloads each public file without a token, checks both source kits and feeds, then tests an interrupted Portable download and reuse of the two small catalogues.
- **Reproduce Windows packages** builds the UI, source archive and encoder on an Apple silicon runner. It checks all 181 files before restoring the file modes and times used by the packagers. The final Setup, Update and Portable hashes must match.
- **Windows desktop acceptance** uses a disposable Windows account. It checks the packages before running them, tests repeated launches, the Start menu shortcut, the 3.2.46 upgrade, reinstall, media export and removal. A profile marker has to survive.

## Installation checks

[The 3.2.47 candidate run](https://github.com/PopetoNM/Toptick/actions/runs/53340633940) checked the rebuilt Windows packages and the Mac image against the tested hashes. On Windows Server 2025 x64 it ran Portable, upgraded the 3.2.46 Setup installation and checked nine update and repair cycles across 21 launches. A separate repair timed out safely under a persistent lock. Setup then waited for a brief directory lock to clear and completed the repair. The profile marker survived uninstall.

## Windows video

The original source test requires explicit BT.709 and limited-range tags. Windows Media Foundation on the Windows Server 2025 runner omitted both. On 3.2.43 the unmodified test reported that absence on 18 clips. See the [original run](https://github.com/PopetoNM/Toptick/actions/runs/53305810477).

[The pixel check](inspect-video.cjs) creates a separate test file in the disposable extraction. It rejects conflicting tags and samples the actual luma and chroma of every red and blue frame against limited-range BT.709. It also retains the frame count, timing, stereo frequency, cancellation and output checks. See the [3.2.47 Windows run](https://github.com/PopetoNM/Toptick/actions/runs/53340633940). Some players may interpret untagged exports differently.
