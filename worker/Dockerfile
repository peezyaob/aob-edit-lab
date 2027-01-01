# AOB render worker (cloud). Build from the repo root:
#   docker build -f worker/Dockerfile -t aob-render-worker .
# Run (values come from the host's secret settings, never from this file):
#   DIRECTOR_RENDER_URL=https://fdcaugbezpkwortcfeph.supabase.co/functions/v1/aob-director-render
#   DIRECTOR_RENDER_TOKEN=<same value as the Supabase secret DIRECTOR_WORKER_KEY>
#   RUNWAYML_API_SECRET / HF_KEY only if paid effects are on
# The Director's sounds and effects are the editor's own code, so the worker needs Node to run it (scripts/director_touches.py).
FROM node:22-slim AS fx
WORKDIR /fx
COPY worker/fx/package.json worker/fx/package-lock.json ./
RUN npm ci --omit=dev

FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends \
      ffmpeg blender curl fonts-dejavu-core fonts-inter libgl1 libegl1 libgles2 libglib2.0-0 \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY worker/requirements.txt worker/requirements.txt
RUN pip install --no-cache-dir -r worker/requirements.txt
COPY worker/ worker/
COPY scripts/render_director_jobs.py scripts/director_cloud.py scripts/director_scenes.py \
     scripts/director_subject_framing.py scripts/director_transcription.py \
     scripts/director_join.py scripts/director_music.py scripts/director_mv.py scripts/director_song.py scripts/director_songfx.py scripts/director_recipe.py scripts/director_grade.py \
     scripts/director_brand.py scripts/director_visuals.py scripts/director_reelfx.py scripts/director_story.py scripts/director_check.py scripts/director_room.py scripts/director_color.py scripts/director_touches.py scripts/director_caption_map.py scripts/
COPY scripts/fonts/ scripts/fonts/
COPY --from=fx /usr/local/bin/node /usr/local/bin/node
COPY --from=fx /fx/node_modules worker/fx/node_modules
COPY app/src/lib/reelfx.ts app/src/lib/reelfxIds.ts app/src/lib/soundfx.ts app/src/lib/renderDraft.ts app/src/lib/editModel.ts app/src/lib/
# Stops the build, not a video, if a file, a font or the drawing library is missing.
RUN node --experimental-strip-types --no-warnings worker/fx/draw.ts sounds /tmp knock \
    && node --experimental-strip-types --no-warnings worker/fx/draw.ts box '{"effect":"word-slam","W":1080,"H":1920,"fps":30,"n":1,"secs":2,"text":"TEST"}' && rm /tmp/knock.wav
RUN sh worker/fetch_models.sh
# The speech model comes with the image: fetched at run time it took about 480 MB of the machine at every start.
# If this download fails the build goes on, and the worker fetches it on first use as before.
RUN python -c "from faster_whisper import WhisperModel; WhisperModel('small', device='cpu', compute_type='int8')" \
    || echo "speech model not stored; it is fetched on first use"
# The stronger speech reader (English; NVIDIA Parakeet, CC-BY-4.0), about 660 MB. Without it the worker listens with the model above.
RUN mkdir -p /opt/speech && cd /opt/speech \
    && curl -fsSL -o p.tar.bz2 https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8.tar.bz2 \
    && echo "32138e576b4f074155bb3c51f3a7c242c741948b5fce2c6e670cfbf43ccd4775  p.tar.bz2" | sha256sum -c - \
    && python -c "import tarfile; tarfile.open('p.tar.bz2').extractall('.', filter='data')" \
    && mv sherpa-onnx-nemo-parakeet-tdt-0.6b-v2-int8 parakeet && rm -rf p.tar.bz2 parakeet/test_wavs \
    || { rm -rf /opt/speech; echo "stronger speech reader not stored; the small model is used"; }
ENV DIRECTOR_STRONG_SPEECH=/opt/speech/parakeet DIRECTOR_AUTO_CAPTIONS=1 DIRECTOR_WHISPER_MODEL=small DIRECTOR_WHISPER_DEVICE=cpu \
    DIRECTOR_WHISPER_COMPUTE_TYPE=int8 DIRECTOR_WHISPER_CPU_THREADS=2 \
    DIRECTOR_SCENE_TRANSITIONS=1 DIRECTOR_SCENE_THRESHOLD=0.32 DIRECTOR_SCENE_MIN_GAP=0.9 \
    DIRECTOR_SCENE_MAX_CUTS=7 DIRECTOR_SUBJECT_FRAMING=1 DIRECTOR_ANALYSIS=1 DIRECTOR_REAL_BEHIND=1 \
    DIRECTOR_POLL_SECONDS=20 DIRECTOR_ISOLATE_STEPS=1 DIRECTOR_CLAIM_LIMIT=1 PYTHONUNBUFFERED=1
CMD ["python", "scripts/render_director_jobs.py", "--loop"]
