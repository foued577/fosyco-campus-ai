# Hébergement gratuit — FoSyCo Campus AI

Architecture de la première version publique, à 0 € et sans carte bancaire :

```
Navigateur ──HTTPS──► Cloudflare Pages (interface React + Pages Function /api/* → proxy)
                              │  même origine : cookie de session first-party, pas de CORS
                              ▼
                      Render (API Node.js, offre Free)
                              │  pooler Supabase (session, IPv4, SSL)
                              ▼
                      Supabase PostgreSQL (offre Free, RLS multi-établissements)

Render ──HTTPS + secret partagé──► Cloudflare Pages /internal/ai/* ──liaison « AI »──► Workers AI
                                   (texte : Gemma 4 26B · reconnaissance vocale : Whisper large-v3-turbo)
Voix de l'interlocuteur : Piper dans le navigateur de l'étudiant (WebAssembly, voir § 6)
```

## 1. Limites des offres gratuites (vérifiées le 27/11/2026)

| Service | Limite qui compte pour FoSyCo | Conséquence |
|---|---|---|
| Render Free | Mise en veille après 15 min sans trafic, environ 1 min pour se réveiller ; 750 h/mois ; disque éphémère | Le premier visiteur après une pause attend environ une minute. Aucun fichier n'est stocké sur le disque de Render. |
| Supabase Free | 500 Mo de base ; **pause après 7 jours sans activité** ; **aucune sauvegarde automatique** ; 2 projets actifs | Sauvegardes manuelles à faire (§ 5). Si le projet est mis en pause, il faut le réactiver dans le tableau de bord. |
| Cloudflare Pages Free | 500 builds/mois ; les appels à `/api` (Pages Functions) comptent dans les 100 000 requêtes/jour de Workers Free | Suffisant pour démarrer. Les pages et fichiers statiques sont illimités. |
| Cloudflare Workers AI | **10 000 neurones/jour**, remis à zéro à 00:00 UTC (1 h à Paris). Sur l'offre Workers Free, au-delà, les appels échouent : **aucune facturation possible** | Un entretien texte complet avec son évaluation consomme environ 100 à 300 neurones (mesuré le 30/11/2026 : 317 neurones pour tous les tests du jour). Quota atteint : message « quota gratuit du jour atteint », la progression est conservée. |
| Render Free (e-mails) | **Ports SMTP 25, 465 et 587 bloqués** depuis le 26/09/2025 | Envoi par l'API HTTPS de Brevo (§ 6 bis). |
| Brevo Free | **300 e-mails/jour**, sans carte. Une adresse Gmail ne peut pas être authentifiée : Brevo remplace l'expéditeur par une adresse `@brevosend.com` | Le nom affiché reste « FoSyCo Campus AI » ; les réponses vont à `MAIL_REPLY_TO`. Un domaine à vous (payant) supprimerait ce remplacement. |
| Cloudflare R2 | Offre gratuite de 10 Go, mais **un moyen de paiement est demandé** à l'activation | **Non utilisé.** Les documents des étudiants restent en base, limités à 2 Mo et 3 fichiers par étudiant. |

Pour passer à une version payante plus tard, aucune reconstruction n'est nécessaire : il suffit de changer d'offre chez chaque fournisseur, ou de pointer `DATABASE_URL`, `AI_PROVIDER` et `OLLAMA_URL` vers d'autres services.

## 2. Supabase

Le projet `fosyco-campus-ai` (Paris, eu-west-3) est créé, et l'initialisation de `deploy/supabase/bootstrap.sql` est appliquée :
- rôle `fosyco_app` sans connexion directe (NOLOGIN) et soumis à la RLS (pas de BYPASSRLS) ;
- `postgres` peut endosser ce rôle à chaque transaction.

Les 7 migrations s'appliquent automatiquement au premier démarrage de l'API.

**À faire dans le tableau de bord Supabase :**
1. **Désactivez la Data API** (Project Settings → Data API → *Enable Data API* : off). FoSyCo ne l'utilise pas. La migration 007 retire déjà tous les droits aux rôles `anon` et `authenticated`, mais il vaut mieux fermer aussi l'API elle-même.
2. **Mot de passe de la base** : Project Settings → Database → *Reset database password*. Gardez-le pour Render uniquement.
3. **Chaîne de connexion** : bouton *Connect* → *Session pooler* (port 5432, utilisateur `postgres.<ref>`). Render ne parle qu'en IPv4 ; la connexion directe de Supabase est en IPv6 seulement.

## 3. Render (API)

1. Créez un compte sur render.com avec votre compte GitHub, puis autorisez l'accès au dépôt privé.
2. *New* → *Blueprint* → choisissez le dépôt : Render lit `render.yaml`.
3. Renseignez les variables demandées :

| Variable | Valeur |
|---|---|
| `PUBLIC_URL` | URL Cloudflare Pages, par exemple `https://fosyco-campus-ai.pages.dev` (à corriger une fois Pages créé) |
| `ALLOWED_ORIGINS` | Facultatif. Domaines autorisés **en plus** de `PUBLIC_URL` (domaine personnalisé…), URL complètes séparées par des virgules. Laisser vide sinon. |
| `DATABASE_URL` / `DATABASE_OWNER_URL` | Chaîne *Session pooler* avec le mot de passe de l'étape 2.2 |
| `SUPER_ADMIN_EMAIL` / `SUPER_ADMIN_PASSWORD` | Votre compte Super Admin (10 caractères minimum) |
| `SMTP_URL` | Laisser vide (les liens d'invitation s'affichent à l'écran) |

Render génère `PROXY_SHARED_SECRET` : copiez-le pour Cloudflare (§ 4).

4. Vérifiez `https://fosyco-api.onrender.com/api/health`, qui doit renvoyer `{"status":"ok"}`.

## 4. Cloudflare Pages (interface + proxy)

1. Créez un compte gratuit sur dash.cloudflare.com, puis *Workers & Pages* → *Create* → *Pages* → *Connect to Git* → choisissez le dépôt.
2. Réglages de build :
   - Root directory : `apps/web`
   - Build command : `cd ../.. && npm ci && npm run build -w apps/web`
   - Build output directory : `dist`
3. *Settings* → *Variables and Secrets* (Production) :
   - `API_ORIGIN` = `https://fosyco-api.onrender.com`
   - `PROXY_SHARED_SECRET` = la valeur de Render, de type **Secret**
   - `NODE_VERSION` = `22`
4. Redéployez, puis reportez l'URL `https://<projet>.pages.dev` dans `PUBLIC_URL` sur Render.

### Connexion refusée (HTTP 403)

Toute requête qui modifie des données (dont la connexion) doit porter l'en-tête `X-FoSyCo-CSRF` et venir d'une origine autorisée. Derrière le proxy, l'API voit l'hôte `fosyco-api.onrender.com` : le domaine Pages doit donc figurer dans `PUBLIC_URL` (toujours autorisé) ou `ALLOWED_ORIGINS`.

- Réponse `{"error":"csrf_origin"}` : le domaine du site n'est pas autorisé. Le journal Render contient « origine non autorisée » avec l'origine reçue et la liste acceptée ; corrigez `PUBLIC_URL` / `ALLOWED_ORIGINS`.
- Réponse `{"error":"csrf"}` : l'en-tête CSRF n'est pas arrivé (proxy ou client modifié).
- Au démarrage, le journal Render affiche « origines autorisées » avec la liste effective. Une valeur qui n'est pas une URL (par exemple le nom de la variable collé à la place de la valeur) empêche le démarrage avec un message explicite : Render garde alors l'ancienne version en ligne.

## 5. Sauvegardes et restauration (Supabase Free n'en fait pas)

Depuis un poste où PostgreSQL est installé (votre PC en a un) :
```
pg_dump "<chaîne Session pooler>" -Fc -f fosyco-AAAAMMJJ.dump
pg_restore -d "<chaîne Session pooler>" --clean --if-exists --no-owner fosyco-AAAAMMJJ.dump
```
Faites-le au moins une fois par semaine, et avant chaque mise à jour importante.

## 6. Intelligence artificielle et voix

| Fonction | Service | État en ligne |
|---|---|---|
| Entretien, rapport d'évaluation, AI Study Project Analyzer | Workers AI `@cf/google/gemma-4-26b-a4b-it` | ✅ Opérationnel (1er mot en ~1 s, rapport en ~1 min) |
| Mode vocal (reconnaissance) | Workers AI `@cf/openai/whisper-large-v3-turbo` | ✅ Opérationnel |
| Voix de l'interlocuteur | **Piper exécuté dans le navigateur** (WebAssembly) : voix féminine siwis, voix masculine MLS | ✅ Opérationnel, sans serveur : modèle téléchargé une fois (≈ 60-75 Mo), puis 0,9 s de calcul pour 2,9 s de parole (mesuré le 30/11/2026). Voix du système en attendant le téléchargement ou si l'appareil ne le permet pas |

**Fonctionnement.** L'API n'appelle jamais Cloudflare avec une clé d'API : elle appelle la passerelle
`https://<projet>.pages.dev/internal/ai/…` (fichiers `apps/web/functions/internal/ai/[[path]].ts` et
`apps/web/proxy/ai-gateway.ts`), qui utilise la **liaison Workers AI** du projet Pages (Settings → Bindings →
Workers AI, nom `AI`). La passerelle exige le secret `PROXY_SHARED_SECRET` (déjà partagé entre Render et
Cloudflare) ; l'API ne joint ce secret qu'aux URL du domaine de `PUBLIC_URL`. Le mode « réflexion » du modèle
est désactivé (latence et quota) et seuls quelques modèles sont autorisés (liste blanche).

**Variables Render** (dans `render.yaml`) : `AI_PROVIDER=openai`,
`OPENAI_BASE_URL=https://fosyco-campus-ai.pages.dev/internal/ai/v1`, `OPENAI_MODEL=@cf/google/gemma-4-26b-a4b-it`,
`WHISPER_URL=https://fosyco-campus-ai.pages.dev/internal/ai/whisper`, `PIPER_URL` vide.
Pour couper l'IA : `AI_PROVIDER=none` et URL vides.

**Données.** Les fiches des modèles Gemma 4 et Whisper large-v3-turbo de Cloudflare indiquent « Zero data
retention ». Cloudflare reste un sous-traitant à mentionner dans la politique de confidentialité ; relisez ses
conditions Workers AI avant d'accueillir de vrais étudiants.

**Autres options sans changer le code :**
- **Serveur IA privé** (votre machine ou un serveur loué) derrière un tunnel HTTPS protégé par jeton : `AI_PROVIDER=ollama`, `OLLAMA_URL=https://…`, `OLLAMA_AUTH_HEADER=Bearer …`. N'exposez jamais Ollama sans protection.
- **Serveur ou API compatible OpenAI** (vLLM, llama.cpp, fournisseur externe) : `AI_PROVIDER=openai`, `OPENAI_BASE_URL`, `OPENAI_API_KEY`, `OPENAI_MODEL`. Vérifiez au préalable les conditions de traitement des données d'étudiants.
- **Voix serveur Piper** (mêmes voix qu'en local) : un serveur Piper joignable en HTTPS, puis `PIPER_URL=https://…`.

## 6 bis. E-mails (invitations, mot de passe oublié)

Sans configuration, aucun e-mail n'est envoyé : l'interface affiche les liens à transmettre soi-même.
Pour envoyer automatiquement, gratuitement :

1. Créez un compte gratuit sur brevo.com (sans carte bancaire).
2. *Senders, domains & dedicated IPs* → *Senders* → ajoutez et validez votre adresse d'expéditeur (lien reçu par e-mail).
3. *SMTP & API* → *API Keys* → *Generate a new API key*. Copiez-la (elle ne s'affiche qu'une fois).
4. Render → fosyco-api → *Environment* : `BREVO_API_KEY` = la clé (vous seul la saisissez),
   `MAIL_FROM` = `FoSyCo Campus AI <votre adresse validée>`, `MAIL_REPLY_TO` = votre adresse. Enregistrez (redéploiement automatique).
5. Testez : *Mot de passe oublié* avec votre adresse, ou une invitation vers une adresse à vous.

Un échec d'envoi (clé invalide, quota du jour atteint) n'interrompt rien : le lien reste affiché à l'écran et
l'erreur est notée dans les journaux Render (« mail delivery failed », sans destinataire ni contenu).

### Projet Supabase en pause (« tenant/user postgres.… not found »)

L'offre gratuite de Supabase met le projet en pause après 7 jours sans activité ; l'API Render ne
démarre plus et son journal affiche `tenant/user postgres.<ref> not found`. Les données sont conservées.

- **Prévention** : le workflow GitHub `Maintien en activité` (`.github/workflows/keepalive.yml`) lit la
  base deux fois par jour via `/api/public/plans`. En cas d'échec, GitHub l'indique (onglet Actions).
- **Réparation** : Supabase → projet → *Restore project* (gratuit, quelques minutes), puis Render →
  *Manual Deploy* → *Restart service* si l'API ne redémarre pas seule.

## 7. Mettre à jour l'application

1. Modifiez le code et envoyez-le sur `main` (`git push`).
2. GitHub Actions lance les 54 tests (deux modes de connexion) et les builds.
3. Render ne déploie que si ces vérifications réussissent (`autoDeployTrigger: checksPass`). Les nouvelles migrations s'appliquent au démarrage de l'API.
4. Cloudflare Pages reconstruit l'interface à chaque push.
5. Vérifiez `/api/health` et l'état des services dans l'espace Super Admin.

Les secrets (`.env`, mots de passe, chaînes de connexion) ne sont **jamais** versionnés : ils se saisissent uniquement dans Render et Cloudflare.

## 8. n8n (plus tard)

L'API est une API HTTP classique : n8n pourra l'appeler avec un compte de service, ou recevoir des webhooks à ajouter. Aucun changement d'architecture n'est nécessaire.
