#!/bin/sh
# Mac backup: same worker, no Docker. First run installs what it needs (Homebrew required).
# Usage: ./run_mac.sh analyze ~/Movies/clip.mov
set -e
cd "$(dirname "$0")"
command -v ffmpeg >/dev/null || brew install ffmpeg
[ -d .venv ] || python3 -m venv .venv
. .venv/bin/activate
pip install -q -r requirements.txt
[ -f models/face_detector.tflite ] || ./fetch_models.sh
# Blender (only for 3D titles): brew install --cask blender
[ -d /Applications/Blender.app ] && export PATH="/Applications/Blender.app/Contents/MacOS:$PATH"
python -m aob_worker "$@"
