# Piano Music

An iPad web app (PWA) for reading, marking up and practicing piano music. Plain HTML/CSS/JS with no bundler or npm dependencies; Verovio (`vendor/verovio`) engraves MusicXML. The user is a **beginner** who hopes to advance: check the levels in `music/` and pitch new pieces accordingly.

## Adding music (the usual request)
1. Write `music/<id>.txt` in the format below. `<id>` is permanent: the user's markings and favorites are keyed by it, so never rename one.
2. Run `node tools/build.mjs`. It checks every measure's length, compiles to `scores/`, draws the library picture, and updates `sw.js` (offline file list).
3. Preview with `node tools/serve.mjs` and look at the engraved page at 820x1180.
4. Commit and push everything, including `scores/` and `sw.js`. The iPad offers a "Refresh" the next time the app is open online.

The site is public, so only add original music or arrangements of public-domain works. Copyrighted music the user owns goes in through "Add music" on the iPad, which stays private to the device.

Changing measures in a published piece moves the user's markings, which are tied to measure positions. Add a new piece instead.

### Score format
Header lines: `title composer genre level(1-5) tags key time tempo marking about pickup`. `key` is sharps (+) or flats (-), so G = 1, F = -1. `pickup` is the number of beats in a partial first measure (length in time-signature beats).

Then `R:` and `L:` lines, one per hand. Repeat them for more lines; both hands need the same number of measures, separated by `|`.
- Note `C#4q.~:3` = pitch, length (`w h q e s`, optional dot), tie to the next note, finger. Order is fixed. Length and dot carry over until changed.
- Middle C is `C4`. Always write accidentals in full (`F#4` in G major); the printed sign is worked out for you.
- Chord `[C3 G3]h:5,1`. Rest `rq`. Staccato `'` after the tie. Slur `(C4q D4 E4)`.
- Dynamics `!p !mf !f`, words `"slowly"` (use `_` for spaces). Repeat `|: ... :|`.
- Not supported: triplets, two voices in one hand, key or time changes, first/second endings. Extend `tools/score.mjs` if a piece needs them.

Levels: 1 First pieces (one hand position, no reaches), 2 Beginner, 3 Late beginner, 4 Intermediate, 5 Advanced. Give fingerings at levels 1-3 wherever the hand moves.

## Code
- `js/app.js` library, forms, import, backup. `js/reader.js` page display, playback controls. `js/player.js` sound. `js/tools.js` standalone metronome and tuner (`js/pitch.js` detects pitch). `js/ink.js` markings. `js/scan.js` photo flattening. `js/engine*.js` + `engrave.js` Verovio worker. `js/db.js` IndexedDB.
- After changing any app file, run the build, or installed iPads never see the change.
- While developing, open `/?nosw` so the offline cache does not serve old files.
- Avoid class names Verovio uses inside SVG (`note`, `staff`, `measure`, `stem`, ...) in unscoped CSS.
