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

## Voix dans le navigateur (version en ligne)

Depuis le retrait de MeloTTS par Cloudflare (20/11/2026), la voix de l'interlocuteur est produite **dans le navigateur de l'étudiant**, avec les mêmes voix Piper (siwis, gilles) que la version locale.

| Composant | Licence | Remarques |
|---|---|---|
| @mintplex-labs/piper-tts-web 1.0.5 | MIT | Intégré au code de l'interface (chargé à la demande) |
| onnxruntime-web 1.18.0 | MIT | Moteur d'inférence WebAssembly, servi depuis notre domaine (`/tts/ort/`) |
| @diffusionstudio/piper-wasm 1.0.0 (piper-phonemize + espeak-ng compilés en WebAssembly) | GPL-3.0 (espeak-ng) | Servi **sans modification** depuis `/tts/piper/`. Il est exécuté comme un programme séparé (arguments en entrée, phonèmes en sortie). En le distribuant, il faut indiquer où obtenir son code source : https://github.com/rhasspy/piper-phonemize et https://github.com/espeak-ng/espeak-ng (mention à faire figurer dans les mentions légales). Faire valider par un juriste avant une exploitation commerciale. |
| Voix féminine fr_FR-siwis-medium | CC BY 4.0 (corpus SIWIS) | Attribution déjà requise (voir plus haut) |
| Voix masculine fr_FR-mls-medium, locuteur 0 | CC BY 4.0 (Multilingual LibriSpeech) | **Attribution requise** : « Voix basée sur Multilingual LibriSpeech (Pratap et al., 2020), CC BY 4.0 ». `fr_FR-gilles-low` n'est pas utilisable dans le navigateur (modèle d'ancienne génération, 130 symboles) |

Les modèles sont téléchargés par le navigateur depuis Hugging Face (dépôt `diffusionstudio/piper-voices`), une seule fois (environ 60 à 75 Mo), puis conservés dans le stockage privé du navigateur.

## Avatars

Les quatre interlocuteurs (Claire Morel, Karim Haddad, Hélène Vasseur, Samuel Nkoulou) utilisent des personnages de la bibliothèque **Microsoft Rocketbox**, publiée sous **licence MIT** (Copyright (c) 2020 Microsoft) : usage commercial autorisé, sans frais. La licence MIT impose de joindre l'avis de copyright et de licence : il est servi avec les modèles (`/avatars/LICENSE-Microsoft-Rocketbox.txt`) et doit aussi figurer dans les mentions légales.

| Interlocuteur | Personnage Rocketbox | Fichier |
|---|---|---|
| Claire Morel | Business_Female_04 | `apps/web/public/avatars/claire.glb` |
| Hélène Vasseur | Business_Female_02 | `apps/web/public/avatars/helene.glb` |
| Karim Haddad | Business_Male_06 | `apps/web/public/avatars/karim.glb` |
| Samuel Nkoulou | Business_Male_05 | `apps/web/public/avatars/samuel.glb` |

Conversion : FBX « _facial » → GLB avec Blender (bpy 5.3, GPL ; seul le résultat est distribué, pas Blender), puis compression avec glTF-Transform (MIT) : textures WebP 1024 px, géométrie meshopt, 36 expressions conservées (15 visèmes, clignements, regard, sourcils, sourire, mâchoire). Scripts : `tools/avatars/`. Les noms et rôles d'interlocuteurs sont fictifs.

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
