#!/bin/sh
set -e
cd /voices
for v in fr_FR-siwis-medium fr_FR-gilles-low; do
  [ -f "$v.onnx" ] || python3 -m piper.download_voices --download-dir /voices "$v"
done
exec python3 -m piper.http_server --data-dir /voices -m fr_FR-siwis-medium --host 0.0.0.0 --port 5050
