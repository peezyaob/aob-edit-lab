#!/bin/sh
# Mac backup: same worker, no Docker. First run installs what it needs (Homebrew required).
#   ./worker/run_mac.sh analyze ~/Movies/clip.mov     one tool on one clip
#   ./worker/run_mac.sh render-queue                  take render jobs while the cloud worker is down
#     (needs DIRECTOR_RENDER_TOKEN set in your shell to the worker key)
set -e
cd "$(dirname "$0")"
command -v ffmpeg >/dev/null || brew install ffmpeg
[ -d .venv ] || python3 -m venv .venv
. .venv/bin/activate
pip install -q -r requirements.txt
[ -f models/selfie_multiclass.tflite ] && [ -f models/isnet.onnx ] || sh ./fetch_models.sh
# Blender (only for 3D titles): brew install --cask blender
[ -d /Applications/Blender.app ] && export PATH="/Applications/Blender.app/Contents/MacOS:$PATH"
if [ "$1" = "render-queue" ]; then
  : "${DIRECTOR_RENDER_TOKEN:?Set DIRECTOR_RENDER_TOKEN to the worker key first}"
  export DIRECTOR_RENDER_URL="${DIRECTOR_RENDER_URL:-https://fdcaugbezpkwortcfeph.supabase.co/functions/v1/aob-director-render}"
  export DIRECTOR_ANALYSIS=1 DIRECTOR_REAL_BEHIND=1 DIRECTOR_WHISPER_DEVICE=cpu DIRECTOR_WHISPER_COMPUTE_TYPE=int8
  exec python ../scripts/render_director_jobs.py --loop
fi
python -m aob_worker "$@"
