# Déploiement, exploitation et maintenance

## 1. Matériel nécessaire (mesures à confirmer sur votre machine)

L'IA tourne sur votre propre serveur. Les performances dépendent donc directement du matériel. Les chiffres ci-dessous sont des **ordres de grandeur** pour Qwen2.5 7B en quantification 4 bits. Ils n'ont pas pu être mesurés dans l'environnement de développement, qui n'a pas de modèle IA : mesurez-les chez vous (voir § 7).

| Configuration | RAM | Réplique de l'interlocuteur | Rapport d'évaluation | Entretiens simultanés réalistes |
|---|---|---|---|---|
| Minimum : CPU 4 cœurs | 16 Go | 15–30 s | 2–5 min | 1 |
| Recommandé : CPU 8 cœurs récents | 16–32 Go | 5–15 s | 1–2 min | 1–2 |
| GPU NVIDIA 8 Go+ de VRAM | 16 Go | 1–3 s | 10–30 s | 4–8 |

- **Des milliers d'étudiants** utilisant la plateforme dans le mois, c'est compatible avec un seul serveur GPU. **Des centaines d'entretiens en même temps** ne le sont pas : il faudrait plusieurs serveurs IA, donc du matériel supplémentaire.
- Sans GPU, réglez `AI_MAX_CONCURRENCY=1`. Les demandes en surplus attendent dans une file (50 au maximum), puis reçoivent un message « réessayez dans une minute ».
- Disque : environ 15 Go (modèle IA 4,7 Go, Whisper small 0,5 Go, voix 0,1 Go, images Docker), plus les données et les sauvegardes.

## 2. Accès depuis Internet sans frais

Il faut un serveur allumé en permanence : votre PC, un mini-PC ou un serveur à domicile. Il faut aussi qu'il soit joignable depuis Internet :

- **Option gratuite (par défaut)** : un sous-domaine gratuit [DuckDNS](https://www.duckdns.org) (par exemple `fosyco.duckdns.org`), et une redirection des ports 80 et 443 de votre box vers le serveur. Caddy obtient alors automatiquement un certificat HTTPS Let's Encrypt, lui aussi gratuit.
- **Nom de domaine personnalisé** (par exemple `campus.fosyco.com`) : comptez environ 10 € par an chez un registraire. **C'est un coût** : à décider par vous, il n'est pas nécessaire au fonctionnement.
- Si votre fournisseur d'accès bloque les ports entrants, il existe des tunnels gratuits (Cloudflare Tunnel avec un compte gratuit). Vérifiez leurs conditions avant de les utiliser pour des données d'étudiants.

## 3. Installation (serveur Linux ou Windows avec Docker Desktop)

```bash
git clone <votre-dépôt> fosyco && cd fosyco/deploy
cp .env.example .env
# Éditer .env : DOMAIN, mots de passe (openssl rand -base64 32), compte Super Admin, SMTP éventuel
docker compose up -d --build
docker compose logs -f ollama-pull   # premier démarrage : téléchargement du modèle (~4,7 Go)
```

Au premier démarrage :
- PostgreSQL crée le rôle applicatif `fosyco_app` ;
- l'application applique les migrations, insère les offres, les 8 scénarios et les ressources, puis crée le compte Super Admin ;
- whisper télécharge le modèle `ggml-small.bin`, et Piper télécharge les voix `fr_FR-siwis-medium` et `fr_FR-gilles-low`.

Ouvrez ensuite `https://<DOMAIN>`, connectez-vous avec le compte Super Admin et créez le premier établissement depuis « Établissements ».

### GPU NVIDIA (facultatif)
Installez le NVIDIA Container Toolkit, puis décommentez le bloc `deploy:` du service `ollama` dans `docker-compose.yml`.

### E-mails
Sans `SMTP_URL`, la plateforme fonctionne quand même. Les liens d'invitation et de réinitialisation s'affichent à l'administrateur, qui les transmet lui-même. Pour automatiser l'envoi, renseignez le SMTP de votre messagerie existante (aucun service payant n'est requis).

## 4. Sauvegardes et restauration

Le service `backup` écrit chaque jour un fichier `deploy/backups/fosyco-AAAAMMJJ-HHMM.dump` et conserve 14 jours d'historique. **Copiez régulièrement ce dossier sur un autre support** (disque externe, autre machine).

Restauration :
```bash
docker compose stop app
docker compose exec -T postgres pg_restore -U fosyco_owner -d fosyco --clean --if-exists < backups/fosyco-AAAAMMJJ-HHMM.dump
docker compose start app
```
Testez une restauration au moins une fois avant la mise en service commerciale.

## 5. Mises à jour

```bash
git pull
docker compose up -d --build app      # les migrations s'appliquent automatiquement au démarrage
```
Les migrations sont versionnées (`apps/api/migrations/NNN_*.sql`), appliquées une seule fois et dans une transaction. Faites une sauvegarde manuelle avant toute mise à jour majeure :
```bash
docker compose exec postgres pg_dump -U fosyco_owner -d fosyco -Fc > backups/avant-maj.dump
```

## 6. Supervision (sans service payant)

- **État des services** : page « Vue d'ensemble » du Super Admin (IA, reconnaissance vocale, synthèse vocale, file d'attente IA, consommation du mois).
- **Santé** : `GET /api/health` (base de données), contrôle intégré au conteneur `app` (`docker compose ps`).
- **Journaux** : `docker compose logs -f app` (JSON structuré, cookies et mots de passe masqués).
- **Audit** : journal des actions d'administration par établissement et global.
- Une surveillance externe gratuite (par exemple un moniteur HTTP sur `/api/health`) est possible si vous le souhaitez.

## 7. Mesurer les performances réelles de votre machine

Une fois la plateforme démarrée :
```bash
docker compose exec ollama ollama run qwen2.5:7b-instruct --verbose "Présentez-vous en deux phrases."
```
La ligne `eval rate` donne le débit en jetons par seconde. Une réplique d'entretien fait environ 60 jetons, un rapport environ 800. Ajustez ensuite `AI_MAX_CONCURRENCY`.

## 8. Variables d'environnement

| Variable | Rôle |
|---|---|
| `DOMAIN` | Nom de domaine public (HTTPS automatique) |
| `OWNER_DB_PASSWORD` / `APP_DB_PASSWORD` | Rôle propriétaire (migrations) et rôle applicatif soumis à la RLS |
| `SUPER_ADMIN_EMAIL` / `SUPER_ADMIN_PASSWORD` | Compte FoSyCo créé au premier démarrage (10 caractères minimum) |
| `OLLAMA_MODEL` | Modèle IA (défaut `qwen2.5:7b-instruct`, Apache-2.0) |
| `AI_MAX_CONCURRENCY` | Générations IA simultanées |
| `WHISPER_MODEL` | `base`, `small` (défaut) ou `medium` |
| `SMTP_URL`, `MAIL_FROM` | Envoi d'e-mails (facultatif) |

Les secrets ne sont jamais envoyés au navigateur. Le fichier `.env` est exclu du dépôt Git.
