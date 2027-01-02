#!/bin/sh
# MediaPipe Tasks models (free, Google). Fetched at build time, never committed.
set -e
D="$(cd "$(dirname "$0")" && pwd)/models"; mkdir -p "$D"
B=https://storage.googleapis.com/mediapipe-models
curl -fsSL -o "$D/face_detector.tflite"   "$B/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite"
curl -fsSL -o "$D/selfie_segmenter.tflite" "$B/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite"
# The stronger cut-out for the clones (Apache 2.0, 16 MB).
curl -fsSL -o "$D/selfie_multiclass.tflite" "$B/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite"
echo "models ready in $D"
