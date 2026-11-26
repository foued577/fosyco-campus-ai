# Rapport de validation — FoSyCo Campus AI

Date : 26/11/2026 · Version : 0.1.0

## Statut global

**Le logiciel est complet et testé dans l'environnement de développement, mais il n'est pas encore déclaré prêt à la commercialisation.**

Le moteur d'entretien, l'évaluation et la voix n'ont pas pu être exécutés avec les **vrais modèles d'IA** dans l'environnement de développement : les téléchargements depuis Ollama et Hugging Face y étaient bloqués. Toute la chaîne a été testée de bout en bout avec un serveur qui reproduit fidèlement le protocole Ollama. En revanche, **la qualité réelle des entretiens et des rapports produits par Qwen2.5 sur votre matériel reste à valider** (§ 4). C'est une condition de mise sur le marché.

Légende : ✅ opérationnel et testé · 🟡 opérationnel, validation restante sur votre machine · ⚪ hors périmètre volontaire

## 1. Tests automatisés

| Suite | Contenu | Résultat |
|---|---|---|
| Intégration API (`npm test`, Vitest + PostgreSQL réel) | Authentification, rôles, CSRF, verrouillage, quotas, suspension, isolation multi-établissements (y compris par **requêtes SQL directes** sous RLS), invitations, moteur d'entretien, évaluation, RGPD, export, purge | **53/53** ✅ |
| Bout en bout (`npm run e2e -w apps/web`, Playwright) | Parcours complet (Super Admin → établissement → admin → étudiant → profil → entretien → rapport → suivi), site vitrine, formulaire commercial, arabe RTL, mobile | **5/5** ✅ |
| Charge (autocannon, 2 vCPU) | Tableau de bord étudiant (≈ 10 requêtes SQL sous RLS), 20 clients simultanés | ≈ 200 req/s, médiane 83 ms, p97,5 252 ms ✅ |
| Production | Build propre depuis Git, serveur en `NODE_ENV=production`, CSP stricte vérifiée dans Chrome (avatar WebGL compris) | ✅ |
| Revue visuelle | Captures d'écran de toutes les étapes clés : clair/sombre, FR/AR, bureau/mobile | ✅ |

## 2. Statut par fonctionnalité

| Fonctionnalité | Statut | Tests réalisés | Limites / conditions |
|---|---|---|---|
| Création et gestion d'un établissement (Super Admin) | ✅ | Intégration + E2E | — |
| Licences, quotas, fonctionnalités par offre, surcharges | ✅ | Quotas étudiants, fonctionnalités par offre, marque blanche | Facturation non intégrée (demandé) ⚪ |
| Demandes commerciales (formulaire → Super Admin → création d'espace) | ✅ | Intégration + E2E | — |
| Invitations admin / collaborateur / étudiant, comptes | ✅ | Usage unique, expiration, rôles autorisés | Sans SMTP, les liens s'affichent à l'admin ; envoi SMTP réel non testé 🟡 |
| Isolation des données entre établissements | ✅ | API + RLS en SQL direct + élévation de privilèges | — |
| Permissions collaborateur (étudiants suivis) | ✅ | Accès refusé aux non-suivis (fiche, rapport, attribution) | — |
| Personnalisation / marque blanche (logo, couleurs, messages FR/EN/AR, page de connexion dédiée) | ✅ | Revue visuelle, contrôle d'offre | Pas de domaine personnalisé par établissement |
| Profil étudiant + documents avec consentement | ✅ | Consentement requis, suppression au retrait | PDF et TXT uniquement |
| Moteur de simulation IA (contexte, relances, personnalisation, niveaux, clôture) | 🟡 | Prompt personnalisé vérifié, historique transmis, flux, marqueur de fin, reprise, panne IA | **Qualité conversationnelle à valider avec le vrai modèle** |
| Bibliothèque : 8 scénarios × 4 niveaux + scénarios d'établissement | ✅ | Création, modification, isolation, consignes masquées aux étudiants | — |
| AI Study Project Analyzer | 🟡 | Profil transmis, résultat enregistré | Qualité de l'analyse à valider avec le vrai modèle |
| Évaluation intelligente (9 critères, score /100, citations vérifiées) | 🟡 | Citations inventées écartées, score recalculé, échec puis relance | Qualité des appréciations à valider ; génération 1–5 min sur CPU |
| Mode texte | ✅ | E2E | — |
| Mode vocal (micro → whisper.cpp → texte ; Piper → voix) | 🟡 | Interface testée ; consentement micro ; whisper-server v1.9.6 compilé ; Piper 1.8.0 installé et API vérifiée | Transcription et synthèse réelles non exécutées ici (modèles non téléchargeables) ; repli voix du navigateur ✅ |
| Interruption de la réponse, reprise de conversation | ✅ | Annulation du flux, réplique partielle conservée | — |
| Mode Avatar (4 personnages, regard, clignements, tête, sourcils, lèvres synchronisées) | ✅ | Rendu WebGL vérifié dans Chrome, mode production + CSP | Style 3D **stylisé, non photoréaliste** ; gestes = tête, sourcils, épaules (pas de mains) ; repli automatique en mode vocal si WebGL échoue |
| Progression, historique, comparaison, objectifs, recommandations | ✅ | Données réelles, E2E | — |
| Tableau de bord établissement (période, difficultés récurrentes, progression moyenne) | ✅ | Agrégats réels, isolation | — |
| Export des statistiques (CSV) | ✅ | Contrôle d'offre | — |
| Multilingue FR / EN / AR + RTL | ✅ | E2E RTL, revue visuelle | L'entretien se déroule toujours en français (demandé) |
| Clair / sombre, responsive | ✅ | Revue visuelle mobile 390 px | — |
| Ressources pédagogiques administrables (officiel ≠ pédagogique) | ✅ | — | Résumés reformulés de 4 pages Campus France ; à réviser périodiquement |
| RGPD : export, suppression de l'historique, suppression du compte, conservation, consentements | ✅ | Intégration | Mentions légales : coordonnées de la société à compléter |
| Sécurité : argon2id, sessions révocables, CSRF, limitation de débit par session, CSP, HSTS, journal d'audit | ✅ | Intégration + vérification des en-têtes | — |
| Déploiement Docker Compose (HTTPS, sauvegardes, restauration) | 🟡 | Étapes de build rejouées hors Docker, binaires vérifiés | **Images non construites ici** (Docker Hub inaccessible) ; à lancer sur votre serveur ; restauration à tester |
| Navigateurs | 🟡 | Chrome (bureau + mobile émulé) | Firefox, Safari et Edge à tester (MediaRecorder Safari : format mp4 prévu) |

## 3. Conditions matérielles

Voir [DEPLOYMENT.md § 1](DEPLOYMENT.md) : 16 Go de RAM minimum. Sans GPU, prévoir une ou deux générations IA simultanées. Un GPU NVIDIA de 8 Go est recommandé pour un usage commercial avec plusieurs établissements actifs en même temps.

## 4. Validation restant à faire sur votre machine (avant commercialisation)

1. `docker compose up -d --build`, puis vérifier « État des services » : les 3 services doivent être au vert.
2. Faire **au moins cinq entretiens réels** (scénarios et niveaux variés, dont un parcours atypique) et vérifier :
   - que l'interlocuteur relance les réponses vagues et reste en français ;
   - qu'il n'invente aucun critère officiel ;
   - que le rapport cite correctement l'étudiant et que les conseils sont pertinents.
   Si besoin, ajuster les consignes dans `apps/api/src/ai/prompts.ts`.
3. Mesurer les temps de réponse (§ 7 de DEPLOYMENT.md) et régler `AI_MAX_CONCURRENCY`.
4. Tester le mode vocal sur Chrome, Firefox, Safari (iPhone) et Edge.
5. Restaurer une sauvegarde sur une base de test.
6. Compléter les mentions légales et la politique de confidentialité (raison sociale, contact).
7. Faire relire la politique de confidentialité par un juriste avant de signer avec des établissements.

Une fois ces points validés, le produit pourra être déclaré prêt à la commercialisation.
