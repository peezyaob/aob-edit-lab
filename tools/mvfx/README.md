# Music video effects kit

Used by the Editor (scheduled task) on music videos. Not loaded by the page.

1. `python3 beatmap.py VIDEO beats.json` finds tempo, beats, bars, kicks (20-150 Hz), snares (1.5-6 kHz), the strongest hits and picture cuts.
2. `python3 fx.py VIDEO beats.json OUT.mp4 --grade street --report fx.json` adds punch-ins on snares, shake on kicks, flashes on bars and hits, RGB split on the biggest hits, zoom blur into cuts, frame stutters every 8 bars, and the street grade. Audio is copied as is, so lip sync never moves. `--skip-until SEC` leaves an AI opening alone; `--strength 1.3` hits harder.
3. Read `fx.json`. Under 8 effects per bar, render again once at `--strength 1.3`.

Needs: ffmpeg, `pip install librosa opencv-python-headless numpy`. Rules and minimums live in the Lab doc `profile/fxkit`.

## Level 2: graphics pass
`python3 gfx.py VIDEO beats.json OUT.mp4 --seg selfie_segmenter.tflite [--skip-until SEC] [--insert still.png@SEC]`
Cuts the artist out of every frame (MediaPipe selfie segmenter, download: storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite) and changes the look every 4 bars: halftone cutout with outline glow, huge word scrolling behind him, color echo trails, black and white with light leaks, three stacked panels, plus a freeze-frame cutout on a gold burst every 8 bars and a glitch into every section. `--insert` drops a still (such as a Higgsfield Angles shot) in for 2 beats. Needs `pip install mediapipe`.

## Cinematic finish (Peezy's pick, Dec 19)
`python3 cine.py VIDEO beats.json OUT.mp4 [--skip-until SEC] [--insert still.png@SEC] [--lyrics lyrics.json]`
Styled after EBK Young Joc "Need Love" (dir. Ordinary Visions): crushed blacks, warm amber and cold night palettes flipping every 8 bars with a white flash, bloom and star glints on jewelry on the big hits, gold dust in the warm sections, cinema bars, zoom pushes into cuts and every other bar. Lyrics (only from Peezy's own words, timed to his voice) sit above the bottom bar, the word being said turns gold. No cutouts.
