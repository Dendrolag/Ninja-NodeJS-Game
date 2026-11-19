# Handoff - Audit de sécurité du 19 novembre 2026

Date: 19 novembre 2026
Auteur: session Claude Code
Statut: terminée, hors étape, à la demande du porteur du projet

## Objectif

Revoir la sécurité de tout le projet (code, dépendances, hébergement, CI) et corriger ce qui doit l'être.

## Ce qui a été fait

Le détail des constats est dans `docs/audit/AUDIT-EXISTANT.md`, section « Audit de sécurité du 19 novembre 2026 » (défauts S6 à S14). En bref:

- **Dépendances de production à faille connue mises à jour** dans leurs plages: proxy-addr 2.0.8 (usurpation d'adresse, critique), body-parser 2.4, qs, engine.io 6.6.10 (déni de service), @xmldom/xmldom 0.8.15 (pixi.js). Outils de développement mis à jour aussi (typescript-eslint 8.73, drizzle-kit 0.31.11, brace-expansion, js-yaml, undici, source-map-js). `pnpm audit --prod` est vide.
- **La CI vérifie les dépendances de production** (`pnpm audit --prod --audit-level high`) avant toute mise en ligne, et tous les workflows n'ont plus que `contents: read`.
- **Une garde à l'entrée des connexions du jeu**: douze connexions simultanées par adresse, trente ouvertures d'un coup puis une par seconde, décidées dans `allowRequest` d'Engine.IO, avant l'identification et la base. Absente par défaut dans `creerServeur` (tests, harnais de charge, bout en bout), posée par `principal.ts`.
- **L'adresse d'une connexion du jeu est lue à travers les mandataires de confiance**, comme Express le fait pour les routes, et ramenée à une clé: une adresse IPv6 compte pour son réseau de 64 bits, ici comme pour les limites des comptes.
- **Une page d'un autre site ne joint plus le jeu** quand des origines sont autorisées (production). Un client sans origine passe.
- **Un message montant ne dépasse plus 32 Ko** au lieu d'un mégaoctet.
- **Le serveur Oracle n'écoute que la machine** (`ADRESSE_D_ECOUTE=127.0.0.1` dans son image).
- **En-têtes**: HSTS, nosniff et sans `Server` au Caddyfile; `Permissions-Policy` et `Cross-Origin-Opener-Policy` sur la page, en développement comme sur Vercel, par une seule fonction partagée.

## Fichiers créés ou modifiés

- `packages/shared/src/bornes.ts`, `index.ts`: `LIMITES_CONNEXIONS` et son type, en données comme les autres limites.
- `packages/shared/src/page.ts`: `entetesDeLaPage` et `POLITIQUE_DES_PERMISSIONS`, les en-têtes de la page en un seul endroit.
- `packages/server/src/adresses.ts` (nouveau): l'adresse du client derrière n mandataires, et sa clé de limite (IPv4, préfixe IPv6 /64).
- `packages/server/src/gardeDesConnexions.ts` (nouveau): plafond et rythme des connexions par adresse, contrôle d'origine.
- `packages/server/src/serveur.ts`: taille maximale des messages, `allowRequest`, comptage des connexions d'Engine.IO, options `limitesDeConnexion` et `adresseDEcoute`.
- `packages/server/src/principal.ts`: pose `LIMITES_CONNEXIONS`, lit `ADRESSE_D_ECOUTE` (une adresse IP, sinon le démarrage s'arrête).
- `packages/server/src/comptes/routes.ts`: l'adresse des limites de tentatives passe par `cleDAdresse`.
- `packages/server/src/fichiers.ts`, `packages/client/scripts/sortieVercel.ts`: lisent `entetesDeLaPage`.
- `deploiement/oracle/Dockerfile`: `ADRESSE_D_ECOUTE=127.0.0.1`.
- `deploiement/oracle/Caddyfile`: en-têtes HSTS et nosniff, `Server` retiré.
- `.github/workflows/ci.yml`, `bascule.yml`, `production-a-jour.yml`: `permissions: contents: read`; audit des dépendances de production dans la vérification.
- `package.json`, `packages/server/package.json`, `pnpm-lock.yaml`: mises à jour des dépendances.
- `docs/audit/AUDIT-EXISTANT.md`, `docs/deploiement.md`, `docs/plan/ROADMAP.md`, `CLAUDE.md`: constats, exploitation, étape 5.19, variable `ADRESSE_D_ECOUTE`.

## Tests

- Ajoutés: `adresses.test.ts` (16: mandataires comptés de droite à gauche, adresse inventée par le client jamais crue, IPv6 /64, IPv4 en IPv6); `gardeDesConnexions.test.ts` (14: plafond, place rendue, rythme, aucune ouverture consommée par une adresse pleine, origines); `serveur.garde.test.ts` (7, vrai serveur et vrais clients: plafond puis place libérée, rythme, adresse vue par le mandataire, réseau IPv6, origine refusée ou admise, message géant qui ferme la connexion); un test de plus aux routes des comptes (clé IPv6) et deux assertions d'en-têtes.
- Résultat: 4 444 tests unitaires verts (278 fichiers). Types, linter et formatage verts. Bout en bout joués en local, au vert et sans erreur de console: `parcours-solo`, `multijoueur`, `lien`. Tests de la base non joués ici (pas de clés Neon dans cette session): aucun fichier de la base n'a changé.
- Couverture de packages/sim: inchangée, aucun fichier du moteur touché.
- État de la CI: à constater après la poussée.

## Décisions et écarts au plan

- Hors étape: audit demandé directement par le porteur du projet. Aucun comportement de jeu ne change. Invisible au joueur, sans numéro de version.
- Limites par adresse fixées à 12 simultanées et 30 puis 1 par seconde, pour laisser jouer une soirée entre amis derrière la même box. À revoir si un groupe plus grand partage une adresse (école, association).
- Les limites ne sont pas posées par défaut dans `creerServeur`, comme les murs et les comptes: tests et harnais ouvrent toutes leurs connexions depuis la même machine. Seul `principal.ts` les pose.
- La migration de Vitest 2 vers 4 n'est pas faite ici (règle 7: trop grosse, elle touche toute l'infrastructure de test et la mesure de couverture): étape `5.19`.

## Problèmes connus et dette

- **Le Caddyfile ne part pas avec la mise en ligne**: relancer `sudo bash installer.sh <clé publique de la CI>` sur la machine Oracle pour poser HSTS et nosniff (procédure dans `docs/deploiement.md`). Le reste part avec la mise en ligne suivante.
- Vitest 2 et sa chaîne: failles connues, dont trois critiques, outils de développement seulement: étape `5.19`.
- Recommandation au porteur du projet, non faite parce qu'elle touche au jeu: un plafond global de parties en cours par serveur. Les limites par adresse ne protègent pas d'une attaque venue de milliers d'adresses.
- Les actions GitHub sont désignées par leur version (`@v7`) et non par leur empreinte de commit: acceptable pour des actions officielles, à revoir si une action tierce s'ajoute.

## Prochaine action exacte

Après la mise en ligne de ce commit, vérifier qu'une partie se joue en production depuis la page publique, puis relancer `installer.sh` sur la machine Oracle et contrôler l'en-tête `strict-transport-security` de `https://serveur.ninja.dendrolag.fr/sante`.

## Étape suivante

Fiche à lire: `docs/plan/ROADMAP.md`, section 3: la prochaine étape reste `5.11`; `5.19` au choix du porteur du projet.
