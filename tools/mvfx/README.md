# Music video effects kit

Used by the Editor (scheduled task) on music videos. Not loaded by the page.

1. `python3 beatmap.py VIDEO beats.json` finds tempo, beats, bars, kicks (20-150 Hz), snares (1.5-6 kHz), the strongest hits and picture cuts.
2. `python3 fx.py VIDEO beats.json OUT.mp4 --grade street --report fx.json` adds punch-ins on snares, shake on kicks, flashes on bars and hits, RGB split on the biggest hits, zoom blur into cuts, frame stutters every 8 bars, and the street grade. Audio is copied as is, so lip sync never moves. `--skip-until SEC` leaves an AI opening alone; `--strength 1.3` hits harder.
3. Read `fx.json`. Under 8 effects per bar, render again once at `--strength 1.3`.

Needs: ffmpeg, `pip install librosa opencv-python-headless numpy`. Rules and minimums live in the Lab doc `profile/fxkit`.
