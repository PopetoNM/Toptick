# Release checks for 3.2.44

The three manual workflows run without repository write access. They use the SHA-256 values recorded here. Run them on a trusted commit with the corresponding application tree.

- **Verify public Toptick downloads** downloads each public file without a token, checks both source kits and feeds, then tests an interrupted Portable download and reuse of the two small catalogues.
- **Reproduce Windows packages** builds the UI, source archive and encoder on an Apple silicon runner. It checks all 181 files before restoring the file modes and times used by the packagers. The final Setup, Update and Portable hashes must match.
- **Windows desktop acceptance** uses a disposable Windows account. It checks the packages before running them, tests repeated launches, the Start menu shortcut, the 3.2.43 upgrade, reinstall, media export and removal. A profile marker has to survive.

## Installation checks

On Windows Server 2025 x64, the initial same-version Setup run exited with code 2 after an upgrade. [A rerun](https://github.com/PopetoNM/Toptick/actions/runs/53316768818) passed with the same packages. A separate stress test failed to request a normal window close. The test now waits for a stable main window, checks that Windows accepted the close request and confirms the renderers exit before the next launch.

The [extended run](https://github.com/PopetoNM/Toptick/actions/runs/53317703335) passed nine update and repair cycles and 21 launches, including Portable and the prior version. All 181 installed files matched after every cycle. The test checked the Start menu shortcut and a profile marker during each cycle. It also checked that uninstall removed the app and preserved the marker. The original Setup error did not recur. Its cause is unconfirmed.

## Windows video

The original source test requires explicit BT.709 and limited-range tags. Windows Media Foundation on the Windows Server 2025 runner omitted both. On 3.2.43 the unmodified test reported that absence on 18 clips. See the [original run](https://github.com/PopetoNM/Toptick/actions/runs/53305810477).

[The pixel check](inspect-video.cjs) creates a separate test file in the disposable extraction. It rejects conflicting tags and samples the actual luma and chroma of every red and blue frame against limited-range BT.709. It also retains the frame count, timing, stereo frequency, cancellation and output checks. See the [3.2.44 Windows run](https://github.com/PopetoNM/Toptick/actions/runs/53317703335). Some players may interpret untagged exports differently.
