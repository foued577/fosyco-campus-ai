# FoSyCo Campus AI

**Your Campus France Interview Simulator.** — *Prepare with confidence. Present your future.*
An initiative by FoSyCo – Foued & Sylvie.

Plateforme SaaS multi-établissements qui entraîne les étudiants internationaux à l'entretien pédagogique d'études en France : entretien conduit par une IA (texte, vocal ou avatar 3D), analyse de cohérence du projet d'études, rapport pédagogique justifié, suivi de progression, administration par établissement et administration centrale FoSyCo.

> Outil indépendant : ni service officiel de Campus France, ni affilié à cet organisme.

## Principes

- **0 € de service externe** : IA (Ollama), reconnaissance vocale (whisper.cpp) et synthèse vocale (Piper) sont auto-hébergées. Aucune API payante, aucune carte bancaire. Voir [docs/LICENSES.md](docs/LICENSES.md).
- **Données isolées par établissement** au niveau de la base (PostgreSQL Row Level Security) et de l'API.
- **Rien de simulé** : statistiques calculées sur les données réelles, évaluations produites par le modèle et vérifiées (citations confrontées à la transcription, score recalculé côté serveur).

## Structure

```
apps/api     API Node.js / Express (TypeScript), migrations SQL, tests d'intégration (Vitest)
apps/web     Interface React / Vite / Tailwind (FR · EN · AR avec RTL, clair/sombre)
deploy/      Docker Compose de production (PostgreSQL, Ollama, whisper.cpp, Piper, Caddy HTTPS, sauvegardes)
docs/        Architecture, déploiement, licences, rapport de validation
```

## Démarrage rapide (développement, Windows / macOS / Linux)

Prérequis : Node.js 22, Docker Desktop (pour PostgreSQL et les services vocaux), Ollama.

```bash
ollama pull qwen2.5:7b-instruct                       # modèle IA (une fois, ~4,7 Go)
docker compose -f deploy/docker-compose.dev.yml up -d  # PostgreSQL + whisper + piper
npm install
cp apps/api/.env.example apps/api/.env                 # puis choisir le mot de passe Super Admin
npm run migrate -w apps/api && npm run seed -w apps/api
npm run dev:api        # http://localhost:4000
npm run dev:web        # http://localhost:5173
```

Connectez-vous avec le compte Super Admin défini dans `.env`, créez un établissement, puis suivez le lien d'activation de l'administrateur.

## Tests

```bash
npm test               # 54 tests d'intégration sur une vraie base PostgreSQL (base fosyco_test)
npm run e2e -w apps/web # 5 tests de bout en bout Playwright (voir docs/VALIDATION.md)
```

## Production

Voir [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) : un serveur (16 Go de RAM recommandés), un nom de domaine, `docker compose up -d --build`.

## Documentation

- [Architecture et sécurité](docs/ARCHITECTURE.md)
- [Déploiement, sauvegardes, mises à jour](docs/DEPLOYMENT.md)
- [Licences des composants, modèles, voix et avatars](docs/LICENSES.md)
- [Rapport de validation](docs/VALIDATION.md)
- [Hébergement gratuit (Cloudflare Pages, Render, Supabase)](docs/HEBERGEMENT.md)
