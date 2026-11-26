# Synthèse vocale auto-hébergée : Piper (piper1-gpl, GPL-3.0) exécuté comme service séparé.
# Voix : fr_FR-siwis-medium (jeu de données CC BY 4.0) et fr_FR-gilles-low (CC0).
FROM python:3.12-slim
RUN pip install --no-cache-dir "piper-tts[http]==1.8.0"
COPY entrypoint.sh /entrypoint.sh
RUN chmod +x /entrypoint.sh
EXPOSE 5050
ENTRYPOINT ["/entrypoint.sh"]
