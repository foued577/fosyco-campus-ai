# Licences des composants

Vérifiées le 26/11/2026. Toutes autorisent un usage commercial de la plateforme sans frais. Les modèles et voix sont téléchargés au premier démarrage depuis leurs sources officielles.

## Services auto-hébergés

| Composant | Licence | Remarques |
|---|---|---|
| Ollama | MIT | Serveur d'inférence local |
| Qwen2.5-7B-Instruct (modèle par défaut) | Apache-2.0 | Usage commercial autorisé. ⚠ D'autres tailles de Qwen2.5 (3B, 72B) ont des licences différentes : vérifier avant de changer de modèle |
| whisper.cpp v1.9.6 | MIT | Reconnaissance vocale |
| Modèles Whisper (ggml) | MIT | Poids publiés par OpenAI |
| Piper (piper1-gpl 1.8.0) | GPL-3.0 | Utilisé tel quel, comme **service séparé** joint en HTTP : le code de FoSyCo Campus AI n'est ni lié ni dérivé. En cas de modification du code de Piper lui-même et de redistribution, la GPL s'appliquerait à ces modifications |
| Voix fr_FR-siwis-medium | Jeu de données SIWIS : CC BY 4.0 | **Attribution requise** : « Voix basée sur le corpus SIWIS (Université d'Édimbourg), CC BY 4.0 », indiquée dans les mentions légales |
| Voix fr_FR-gilles-low | Jeu de données : CC0 | Aucune restriction |
| PostgreSQL 16 | PostgreSQL License | |
| Caddy 2 | Apache-2.0 | HTTPS automatique (certificats Let's Encrypt gratuits) |

Voix **écartées** pour un usage commercial : `fr_FR-tom` (jeu de données sous AGPLv3) et `fr_FR-upmc` (CC BY-SA 4.0, obligation de partage à l'identique).

## Avatars
Les quatre personnages (Claire Morel, Karim Haddad, Hélène Vasseur, Samuel Nkoulou) sont **entièrement générés par le code** de FoSyCo (Three.js, géométrie procédurale). Aucun modèle 3D, aucune texture ni aucune photographie tierce : aucune licence d'avatar à respecter. Les noms et visages sont fictifs.

Les avatars photoréalistes n'ont pas été retenus. Les modèles humains prêts à l'emploi viennent soit de services fermés ou payants, soit de banques d'images aux conditions d'usage commercial incertaines.

## Bibliothèques (extrait)

| Paquet | Licence |
|---|---|
| React, React Router, Vite, Tailwind CSS, Three.js | MIT |
| Express, pg, Zod, Helmet, Multer, Pino, unpdf, @node-rs/argon2 | MIT |
| Nodemailer | MIT-0 |
| Polices Bricolage Grotesque, Atkinson Hyperlegible, IBM Plex Sans Arabic | SIL OFL 1.1 |

Liste complète : `npx license-checker --production --summary` à la racine du projet.

## Contenus
- Les ressources « officielles » sont des **résumés reformulés** de pages publiques de Campus France, accompagnés d'un lien vers la source. Aucun texte n'est reproduit, et le logo de Campus France n'est pas utilisé.
- Le logo, l'identité visuelle et les textes de FoSyCo Campus AI sont des créations originales.
