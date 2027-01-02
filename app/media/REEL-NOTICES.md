# Toptick trade video media

[Car-Credits.txt](Car-Credits.txt) lists the 40 photos and 30 tracks. Keep it with copies of these assets. Each photo has separate terms. The photographs, customer uploads and market data retain their own terms.

## Photography

The two garage catalogs give the credited names, Commons file links and selected licence links. [The provenance ledger](reel-provenance.json) keys each entry to the packaged JPEG by SHA-256. It also records the Commons page ID, description revision and original file SHA-1, source notices, prior editing credits, Flickr references where supplied and changes made for Toptick. Original and optimized file hashes refer to different bytes.

On 1 January 2027 the 39 retained hashes were matched to the local photo preparation records. All 40 file pages were checked using the [Commons image information API](https://commons.wikimedia.org/wiki/Special:ApiHelp/query%2Bimageinfo), description revisions and upload histories, including five uncropped source pages. The other 19 second-garage source SHA-1 values also matched the original acquisition records. The first garage retained source links and optimized hashes but no acquisition SHA-1 values. The ledger records the current Commons hashes for those originals. Use the fixed revision links in the credits and the file histories to recheck work after a source change.

* 34 photos use CC BY-SA. Four use 2.0, two use 3.0 Unported, one uses 3.0 Germany and 27 use 4.0. Five other photos use CC BY 2.0. One uses CC0 1.0.
* The Ferrari F40 and Maserati MC20 use the CC BY-SA option. The GranCabrio uses CC BY-SA 4.0 from the available versions. Preserve Matti Blume's embedded notices and the [Porsche 959 credit line](https://commons.wikimedia.org/?curid=25334951).
* [MrWalkr’s One:1](https://commons.wikimedia.org/?curid=167002432) replaces the previously disputed licence metadata. The original source SHA-1 matches the unmodified JPEG and its file page records the author’s own work under CC BY-SA 4.0.
* File metadata and Commons reviews support attribution. They cannot establish every uploader's title or permission for marks, identifiable people, advertising or implied endorsements. Review individual intended uses.

For sharing, open **Credits** beside **Save PNG**, select the output and copy the text into the post. Each frame carries the active photo credit, a direct source and licence URL, edits and applicable ShareAlike notice. PNG also stores UTF-8 description metadata for the final shot. MP4 carries visible credits throughout, with the full text available separately in the editor. Do not rely on platforms retaining metadata. Avoid cropping off the credits and disclose further edits.

Keep ShareAlike adaptations under their respective licences or another option expressly permitted by those terms. If an integrated composition constitutes an adaptation, the obligation can reach the composition. Check licence compatibility and permissions for any combined material, including audio, before publishing. See [Creative Commons guidance on adaptations and collections](https://creativecommons.org/faq/#when-is-my-use-considered-an-adaptation).

## Music

© 2026 Plamen. The 30 original compositions, scores and recordings in [the catalog](soundtracks/catalog.json) are licensed under [Creative Commons Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/) to the extent of the rights Plamen controls. [Full legal text](../licenses/CC-BY-4.0.txt). You can share, remix and synchronize them, including commercially. Credit **Toptick**, retain the copyright notice, identify the track, include the license link, preserve any supplied attribution and describe edits, including synchronization. No endorsement is implied. No warranty is given. The soundtrack license does not apply to a user's custom audio or change the terms of a photo.

An example for a clip from the first track is “Black Ice by Toptick, © 2026 Plamen. CC BY 4.0 https://creativecommons.org/licenses/by/4.0/ · Excerpt synchronized to video. No warranty.” The editor prepares credits for the selected track. Add details of any later edits.

The local generator in `scripts/compose-tracks.py` contains 30 scores, seeded NumPy synthesis, generated percussion and effects, and local FFmpeg encoding. Inspection found no sample imports or network inputs. All score titles, genres, tempos and derived filenames matched the catalog. FFprobe confirmed matching tags, stereo MP3 at 44.1 kHz and durations consistent with the render log. The ledger pins the generator and all MP3s. No music was downloaded, uploaded or re-rendered for this review.

The generator code is under AGPL-3.0-only. The original scores within it are also available as musical works under CC BY 4.0. These grants cover only rights controlled by Plamen. The provenance checks cannot establish melodic uniqueness or exclusive rights.

## Source and build checklist

1. Preserve this document, `media/Car-Credits.txt`, `media/reel-provenance.json`, all three `catalog.json` files and exactly their listed 40 JPEGs and 30 MP3s. Exclude all other media, especially `garage-a/Toptick-trade.mp4`, test outputs, user imports and working files. Keep the generator and scores in the authorized source kit with their applicable terms.
2. Keep `scripts/reel-media.js`, `src/reel-{library,credits,paint,png}.js`, `src/trade-reel.js`, `src/trade-video.{js,css}`, the normal app and native export dependencies, and the three reel test files. The existing bundle step calls `packageMedia()`. Deliver its complete notice in both `dist/LICENSES.txt` and `dist/media/Car-Credits.txt`. Retain the loose notice with download releases.
3. Run `node --test tests/reel-credits.test.js tests/reel-media.test.js tests/trade-reel.test.js`, then build. Compare the packaged credits with this directory's text. Review source, edits and rights before refreshing any recorded hash. Check that the installer and source archive retain the notices.
4. Isolated checks passed for the 70 assets, notice and three negative packaging fixtures. A headless Chromium test opened the editor, decoded all three PNG aspect ratios, checked the last photo's Unicode credit and exercised a 144-frame, four-photo MP4 export with music and a data credit. The save bridge was simulated. Native muxing, actual file dialogs, installers and public downloads require separate release checks.
