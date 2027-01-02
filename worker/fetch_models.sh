#!/bin/sh
# MediaPipe Tasks models (free, Google). Fetched at build time, never committed.
set -e
D="$(cd "$(dirname "$0")" && pwd)/models"; mkdir -p "$D"
B=https://storage.googleapis.com/mediapipe-models
curl -fsSL -o "$D/face_detector.tflite"   "$B/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite"
curl -fsSL -o "$D/selfie_segmenter.tflite" "$B/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite"
# The stronger cut-out for the clones (Apache 2.0, 16 MB).
curl -fsSL -o "$D/selfie_multiclass.tflite" "$B/image_segmenter/selfie_multiclass_256x256/float32/latest/selfie_multiclass_256x256.tflite"
# The clones' clean edges: hair, fingers, sleeves (IS-Net, Apache 2.0, 179 MB).
curl -fsSL -o "$D/isnet.onnx" "https://github.com/danielgatis/rembg/releases/download/v0.0.0/isnet-general-use.onnx"
echo "60920e99c45464f2ba57bee2ad08c919a52bbf852739e96947fbb4358c0d964a  $D/isnet.onnx" | sha256sum -c - 2>/dev/null || echo "60920e99c45464f2ba57bee2ad08c919a52bbf852739e96947fbb4358c0d964a  $D/isnet.onnx" | shasum -a 256 -c -
echo "models ready in $D"
