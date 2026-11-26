# Architecture technique

## Vue d'ensemble

```
Navigateur ──HTTPS──► Caddy ──► app (Node.js : API Express + interface React compilée)
                                   │
                                   ├── PostgreSQL 16 (RLS multi-établissements)
                                   ├── Ollama        (LLM : conversation, évaluation, analyse)
                                   ├── whisper.cpp   (parole → texte, français)
                                   └── Piper         (texte → parole)
```

Tous les services tournent sur la même machine (ou le même réseau privé). Aucun appel sortant vers un service tiers n'est nécessaire au fonctionnement.

| Choix | Justification (performances, licences, sécurité, budget) |
|---|---|
| React + Vite + Tailwind | Bundle initial léger (~125 Ko gzip), pages authentifiées et avatar chargés à la demande. MIT. |
| Express 5 + TypeScript | Simple à auto-héberger, un seul processus sert API et interface. MIT. |
| PostgreSQL 16 auto-hébergé | Row Level Security native pour l'isolation, aucun quota ni mise en pause (contrairement au palier gratuit Supabase). |
| Ollama + Qwen2.5 7B Instruct | Apache-2.0, bon niveau en français, sorties JSON contraintes par schéma, ~6 Go de RAM en quantification 4 bits. |
| whisper.cpp | MIT, CPU-friendly, conversion audio intégrée (ffmpeg). |
| Piper | Rapide sur CPU ; exécuté comme service séparé (GPL-3.0, pas d'intégration dans le code). |
| Three.js (avatar procédural) | MIT ; personnages 100 % originaux, aucune licence de modèle 3D tierce. |

## Modèle multi-établissements et sécurité

### Rôles
- **Super Admin FoSyCo** (`users.is_super_admin`) : établissements, licences, offres, quotas, fonctionnalités, utilisateurs, demandes commerciales.
- **Administrateur** d'établissement : membres, invitations, scénarios, attributions, personnalisation, statistiques, journal.
- **Collaborateur** : invite des étudiants, attribue des exercices, suit **les étudiants qui lui sont rattachés** (ou tous, si l'établissement l'autorise).
- **Étudiant** : profil, entretiens, rapports, progression, analyse de projet.

Un même compte peut appartenir à plusieurs établissements (table `memberships`) ; la session porte l'établissement actif.

### Défense en profondeur
1. **API** : chaque route vérifie le rôle (`requireRole`, `requireSuper`), valide les entrées (Zod) et filtre par établissement.
2. **Base de données** : l'application se connecte avec le rôle `fosyco_app` (`NOBYPASSRLS`). Chaque transaction positionne `app.user_id`, `app.tenant_id`, `app.role` (`set_config(..., true)` : portée limitée à la transaction). Toutes les tables d'établissement ont des politiques RLS ; la fonction `can_access_student()` centralise la règle « qui peut voir quel étudiant ».
3. **Déclencheurs de garde** : empêchent l'élévation de privilèges sur des colonnes que la RLS autorise en ligne (ex. un utilisateur ne peut pas modifier `is_super_admin`, un admin ne peut pas changer sa formule ou ses quotas, un rapport prêt n'est plus modifiable).
4. **Fonctions `SECURITY DEFINER`** minimales pour les opérations hors contexte (connexion, invitation, demande commerciale publique), chacune exposant le strict nécessaire.

Les tests `apps/api/test/auth-tenancy.test.ts` vérifient l'isolation **par requêtes SQL directes** avec le rôle applicatif, pas seulement via l'API.

### Authentification
- Mots de passe : argon2id (paramètres OWASP), temps de réponse égalisé si l'e-mail n'existe pas.
- Sessions opaques (32 octets aléatoires), stockées hachées (SHA-256), révocables, cookie `httpOnly` + `SameSite=Lax` + `Secure` en production.
- CSRF : en-tête `X-FoSyCo-CSRF` obligatoire sur toute requête modifiante (impossible à poser en cross-origin sans pré-vol) + contrôle de l'`Origin`.
- Verrouillage 15 min après 8 échecs ; limitation de débit (connexion, mot de passe, formulaires publics) ; pot de miel anti-robots sur le formulaire commercial.
- En-têtes : CSP stricte (`script-src 'self'`), HSTS, `frame-ancestors 'none'`, `nosniff`.

## Moteur d'entretien

1. Le **prompt système** est construit à partir du profil déclaré, du scénario (consignes, thèmes, objectifs), du niveau (débutant → expert), du personnage fictif, des consignes de l'établissement, et des thèmes décrits publiquement par les Espaces Campus France. Il interdit d'inventer des règles officielles, de prédire une admission ou un visa, de demander des documents ou montants, et neutralise les tentatives d'injection dans les réponses de l'étudiant.
2. **Tour de parole** (`POST /api/simulations/:id/turn`) : enregistre la réponse, envoie tout l'historique au modèle (contexte conservé), renvoie la réplique **en flux SSE** ; un filtre retire le marqueur de fin `<<FIN>>` même découpé entre plusieurs jetons.
3. **Clôture** : par le modèle (marqueur), par le nombre de questions du scénario, ou à la demande de l'étudiant. Interruption (coupure de parole, déconnexion) : la partie déjà dite est conservée, l'entretien reprend.
4. **Évaluation** asynchrone : sortie JSON contrainte par schéma, puis
   - chaque citation est vérifiée contre les réponses réelles de l'étudiant (normalisation Unicode) ; les citations introuvables sont écartées ;
   - le score global est **recalculé côté serveur** (moyenne des critères observés), jamais repris du modèle ;
   - critères non observés signalés comme tels.
   Les évaluations en attente sont relancées au redémarrage ; une évaluation échouée peut être relancée par l'étudiant.
5. **Recommandations** : calculées à partir des 3 dernières évaluations réelles (critères les plus faibles → scénarios ciblés).

## Voix et avatar
- Micro : `MediaRecorder` (webm/ogg/mp4 selon le navigateur) → `POST /api/voice/stt` → whisper.cpp. Consentement microphone obligatoire (enregistré). **L'audio n'est jamais écrit sur disque ni en base.** La transcription est modifiable avant envoi.
- Voix de l'interlocuteur : la réplique est découpée en phrases pendant le streaming et synthétisée par Piper phrase par phrase ; repli automatique sur la synthèse du navigateur si Piper est indisponible.
- Avatar : Three.js, visage sculpté procéduralement, regard (micro-saccades), clignements, hochements d'écoute, regard de réflexion, expressions des sourcils, **synchronisation labiale pilotée par l'amplitude audio réelle** (Web Audio `AnalyserNode`). En cas d'échec WebGL, bascule automatique en mode vocal.

## Quotas et offres
Offres `starter`, `professional`, `enterprise` (table `plans`, modifiables par le Super Admin) ; surcharges par établissement (`quota_overrides`, `feature_overrides`). Contrôles : places étudiants/équipe (y compris invitations en attente), simulations mensuelles, fonctionnalités (vocal, avatar, scénarios personnalisés, marque blanche). La consommation est tracée dans `usage_events`. La table `licenses` et le rattachement `tenants.plan_id` sont prêts pour brancher un module de facturation.
