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

## Effects library (music videos and effect tutorials Peezy sent, Jan 1 2027)
Two steps for every clip:
1. `python3 matte.py VIDEO DATA --model rvm_resnet50_fp32.onnx --face face_detection_yunet_2023mar.onnx` cuts him out of every frame and tracks his face. Run it once per clip (about half a second a frame). Look at the cutout before using it. If wall or a curtain shows beside his hip, list the frames in `DATA/fix.json` as `{"behind_hip": [[from, to]]}`, or use another moment.
2. `python3 mvlib.py VIDEO plan.json OUT.mp4 --data DATA` puts the effects where the plan says. `python3 mvlib.py --list` names them all and says which ones are ASK FIRST (Peezy turned those looks down on Dec 21, so use them only when he asks). The first two example plans are one effect per bar on his SCAMMER clip. `new-50.json` is a list of the 50 added Jan 2 2027: each has its moment in that clip and its own plan.

Placement rules (Peezy, Jan 1 2027: clear, neat, planned, nothing over him or distorting him). Keep them when adding an effect:
- No cutout look (Jan 2 2027). Grade him and the room together with one grade, and light with something so wide it has no edge (`tone`, `light`, `lit`). Never grade or blur the room on its own: that is what left white or gray around him. Use the cutout only when something really goes behind him (`top`, `over`).
- No bright wall glowing around him.
- He is always the top layer. Anything added goes behind him or in the empty space beside him, on the plainest wall.
- Titles and lyrics size themselves to the biggest empty space for as long as they are up. Never across his face or body.
- Zooms and shakes turn on his face, ease in and out, have motion blur and never show the edge of the picture.
- His skin stays his real color under every light. The shirt stays black and the room holds one color.
- Pick the moment that fits the effect, then look at stills before the full render.

Music videos and personal footage only, never AOB credit videos. Audio is copied as is, and speed effects land back on the song. Take `at` times from `beatmap.py`.

Needs: ffmpeg, `pip install onnxruntime opencv-contrib-python numpy pillow scipy rife-ncnn-vulkan-python-tntwise`, and these free models (not in the repo):
- rvm_resnet50_fp32.onnx from the PeterL1n/RobustVideoMatting v1.0.0 release
- face_detection_yunet_2023mar.onnx from opencv/opencv_zoo
- the rife-v4.6 folder from the nihui/rife-ncnn-vulkan 20221029 release, for slow motion. Point `RIFE_MODEL` at it. Without it slow motion steps.

Fonts in `fonts/` are from Google Fonts (open licenses).
