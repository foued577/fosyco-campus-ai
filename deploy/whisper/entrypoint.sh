#!/bin/sh
# Télécharge le modèle au premier démarrage (volume persistant), puis lance le serveur.
set -e
MODEL="${WHISPER_MODEL:-small}"
FILE="/models/ggml-${MODEL}.bin"
if [ ! -f "$FILE" ]; then
  echo "Téléchargement du modèle Whisper ${MODEL}…"
  cd /models && sh /opt/download-ggml-model.sh "$MODEL" /models
fi
exec whisper-server --host 0.0.0.0 --port 8178 -m "$FILE" -l fr --convert -t "${WHISPER_THREADS:-4}"
