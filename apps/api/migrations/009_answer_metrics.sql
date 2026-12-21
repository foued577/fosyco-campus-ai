-- Coaching oral : mesures objectives de chaque réponse orale, relevées par le navigateur
-- (temps de réflexion avant de parler, durée de parole). Le nombre de mots, les hésitations et le
-- débit sont calculés par le serveur à partir de la transcription. Aucun enregistrement audio n'est conservé.
ALTER TABLE messages ADD COLUMN IF NOT EXISTS metrics jsonb;
