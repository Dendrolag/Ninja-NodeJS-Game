# CLAUDE.md - Neon Ninja (réécriture)

Constitution stable du projet, lue par Claude Code au début de chaque session. Elle contient les règles durables et l'index. Elle ne contient ni le plan d'exécution (docs/plan/ROADMAP.md) ni l'état d'avancement (docs/handoffs/). La garder courte et stable, cible sous 150 lignes.

## Le projet en bref

- Jeu multijoueur navigateur en temps réel: capturer des bots en les touchant, capturer les autres joueurs pour leur voler tous leurs bots d'un coup.
- Le jeu existe et a été joué. C'est un prototype réussi qui a atteint sa limite structurelle, pas un projet en échec.
- Réécriture complète sur des bases saines. On préserve le gameplay réglé depuis deux ans, on reconstruit tout le reste.
- Objectifs: jeu évolutif, robuste, performant, couvert par des tests, qui tienne dans le temps. Puis parties privées et publiques, plus de 100 bots à l'écran, comptes et progression.

## Règles non négociables

1. **Cœur de simulation pur.** packages/sim ne fait aucune entrée-sortie. Pas de réseau, pas de DOM, pas de Date.now(), pas de Math.random(). Le temps (dt) et l'aléa (graine) sont injectés depuis l'extérieur. Forme du moteur: `tick(etat, entrees, dt)` qui renvoie un nouvel état. La règle complète et son enforcement par le linter sont dans .claude/rules/sim-purity.md.
2. **Déterminisme.** Mêmes entrées, même sortie. Tout hasard passe par le générateur à graine de packages/shared.
3. **Tests d'abord.** On ne porte aucune logique sans un test qui la couvre. La couverture de packages/sim ne baisse jamais.
4. **Le legacy fait foi sur le gameplay.** Les tests de caractérisation de l'étape 0.2 sont la référence du comportement attendu. Ils s'exécutent contre le legacy, jamais contre le nouveau code: ce sont un étalon, pas une cible que packages/sim devrait faire passer. On les lit avant de porter, et on écrit les tests unitaires équivalents dans le nouveau paquet.
5. **Aucun état global mutable.** C'était la cause des blocages du legacy.
6. **Une étape égale une conversation.** On ne fusionne jamais deux étapes.
7. **Aucun bug ni incohérence n'est laissé en place.** Tout défaut découvert en cours de route se traite immédiatement, y compris hors du périmètre de l'étape en cours: code, documentation, constitution. On ne reporte pas, on ne se contente pas de le noter. Deux précisions: `legacy/` reste figé en lecture seule, ses bugs se notent et ne se portent pas; et un défaut trop gros pour l'étape en cours devient une étape à part entière, planifiée dans le ROADMAP, jamais une ligne de dette.

## Cible de couverture

Couvrir profond là où vit le gameplay, léger ailleurs. **80 à 90 pour cent sur packages/sim uniquement.** Viser 100 pour cent partout produirait des tests fragiles sur du code de liaison qui ne protègent de rien.

## Stack

- TypeScript strict partout. pnpm avec workspaces. ESM.
- Serveur: Node.js, Express, Socket.IO. État encapsulé par partie (GameRoom), plusieurs parties via RoomManager.
- Client: PixiJS pour le rendu in-game (lueur néon en filtre GPU), DOM pour les menus.
- Persistance: PostgreSQL via Neon, accès par le pooler. Le branchement Neon fournit les bases de test isolées.
- Hébergement (depuis l'étape 5.3): la page sur Vercel, le serveur de jeu sur Render en offre gratuite à Francfort, la base sur Neon. Mise en ligne par la CI après les tests, procédure et exploitation dans `docs/deploiement.md`. Fly.io si la latence le justifie plus tard.
- Tests: Vitest en unitaire et intégration, Playwright en bout en bout.
- Intégration continue: GitHub Actions. On pousse directement sur `master`, sans protection de branche: rien ne part en ligne tant que la CI est rouge.

## Structure du dépôt

- `packages/sim`, le cœur de simulation pur, le plus testé, zéro entrée-sortie.
- `packages/server`, Express, Socket.IO, GameRoom et RoomManager. Dépend de sim.
- `packages/client`, PixiJS et interface.
- `packages/shared`, constantes, types partagés, générateur à graine, schémas de validation.
- `legacy/`, le code d'origine en lecture seule. **Jamais modifié.**
- `docs/plan/`, la carte et les fiches d'étape.
- `docs/design/`, les maquettes et le journal de conception.
- `docs/handoffs/`, les recaps de fin de session.
- `docs/audit/`, l'audit de l'existant.
- `tests/e2e/`, les scénarios Playwright.
- `deploiement/`, la mise en ligne d'un commit et ses vérifications (étape 5.3), lancée par la CI.
- `tests/charge/`, le harnais de charge du serveur (étape 5.1) et l'outil d'empreinte des parties, qui prouve qu'une optimisation ne change rien au jeu (étape 5.2); ses chiffres de référence sont dans `docs/mesures/`. La mesure sous Linux se lance en poussant une branche `mesure-charge/` (`.github/workflows/charge.yml`).

## Base legacy de référence

**v0.8.6**, l'ancien sommet de `master` (commit `bc44b32`), archivé sous l'étiquette `v0.8.6` depuis que l'étape 6.1 a fusionné la réécriture dans `master`. C'est la version qui a réellement tourné, et elle correspond au périmètre v1 figé le 29 juin: mode Classique seul.

À savoir: le corpus de fiches d'origine visait `mode-strategique` v0.9.0, qui contient un mode tactique avec capture par cône. Cette version a été écartée. Les fiches concernées (0.1, 0.2, 1.1 à 1.5) ont été rebasées. Le mode tactique est revenu à l'étape 7.1, comme mode enfichable, avec les valeurs de la v0.9.0 et des règles tranchées par le porteur du projet le 12 septembre 2026 (`docs/plan/etape-7-1.md`). Détail dans la section 5 de docs/plan/ROADMAP.md.

Note: `server.js` est identique entre v0.8.5 et v0.8.6, seuls le client et les styles diffèrent.

## Commandes

Gestionnaire de paquets: **pnpm**. Node 24. Si `pnpm` est absent: `npm i -g pnpm` (corepack échoue sans droits administrateur sur cette machine).

```bash
pnpm install              # installer les dépendances
pnpm verify               # types, linter et tests: à lancer avant tout commit
pnpm typecheck            # vérifier les types sur tous les paquets
pnpm lint                 # linter, dont l'invariant de pureté de packages/sim
pnpm format               # formater; pnpm format:check pour vérifier sans écrire
pnpm test                 # tests unitaires et d'intégration (Vitest), base comprise
pnpm test:watch           # les mêmes, en surveillance
pnpm test:coverage        # couverture, mesurée sur sim et shared
pnpm test:e2e             # tests de bout en bout (Playwright)
pnpm charge               # harnais de charge du serveur (--banc, --melange, --reseau, --rapide, --mode tactique ou equipes, --sortie fichier.json)
pnpm base:generer         # écrire la migration qui suit un changement de packages/server/src/base/schema.ts
pnpm base:migrer          # appliquer les migrations à la base de DATABASE_URL
pnpm base:rattraper       # succès des comptes existants, une fois (3.7), et pnpm base:mesurer pour la rétention
```

Lancer un sous-ensemble de tests: `pnpm test <motif>`, par exemple `pnpm test purity` ou `pnpm test packages/sim`. Les tests sont répartis en deux projets Vitest (`vitest.workspace.ts`): `unitaires`, et `base`, qui crée une branche Neon neuve, la migre, puis la supprime; `pnpm test --project unitaires` s'en passe.

Base de données (depuis l'étape 3.1): PostgreSQL sur Neon, projet `neon-ninja`. Trois variables d'environnement, jamais commitées: `DATABASE_URL`, l'adresse par le pooler; `NEON_API_KEY` et `NEON_PROJECT_ID`, pour les branches de test. Les deux dernières sont aussi des secrets du dépôt GitHub. Sans elles, les tests de la base sont sautés en local et font échouer la CI. Le jeu, lui, tourne sans base, en invités seulement; avec `DATABASE_URL`, le serveur branche les comptes (étape 3.2: inscription, connexion, session par jeton), leur progression de fin de partie (étape 3.3), la gestion du mot de passe (étape 3.4: changement depuis le profil, code de secours pour un mot de passe oublié), les succès (étape 3.7: attribués en fin de partie, montrés en fin de partie, au profil et sur la fiche) et les défis de la semaine (étape 3.10: relevés en fin de partie, montrés à l'accueil et en fin de partie), sur une base migrée par `pnpm base:migrer`.

```bash
pnpm build                # compiler les paquets et empaqueter la page du jeu
pnpm dev                  # compiler, empaqueter, puis lancer le jeu sur http://localhost:3000
pnpm dev:server           # compiler puis lancer le serveur seul, sans refaire la page
```

**Le jeu est jouable dans un navigateur depuis l'étape 4.3**: `pnpm dev`, puis ouvrir http://localhost:3000. Le serveur sert la page empaquetée par esbuild (`packages/client/web`, produite par `pnpm build`) et les ressources de `assets/`, et décode les murs des cartes. Variables d'environnement: `PORT`; `ORIGINES_AUTORISEES` (liste séparée par des virgules) pour le contrôle d'accès du navigateur, Socket.IO et routes des comptes; `MANDATAIRES_DE_CONFIANCE`, nombre de mandataires devant le serveur dont on croit `X-Forwarded-For`, zéro par défaut, dont dépendent aussi les limites de connexions par adresse; `ADRESSE_D_ECOUTE`, l'interface d'écoute, toutes par défaut, 127.0.0.1 sur la machine Oracle; `CHEMIN_CLIENT` et `CHEMIN_RESSOURCES` pour servir la page et les ressources depuis un autre dossier; `SERVIR_LA_PAGE` (« non » en production, où Vercel sert la page) `VERSION_DU_JEU` (le commit en production: une page d'un autre commit est refusée), et `PORT_DES_METRIQUES` (étape 5.15: la surveillance de la production, route `/metriques` sur 127.0.0.1 seulement; absente, rien de plus n'est mesuré). La route `/sante` rend la version, l'activité du serveur et l'adresse vue du demandeur. « Partie rapide » mène à la première partie publique en attente, ou à une nouvelle partie publique. Depuis la reprise des écrans du jalon 3, la page permet aussi de parcourir les parties publiques, de rejoindre une partie privée par son code, de créer une partie publique ou privée, de se connecter à un compte, de consulter son profil et, depuis l'étape 3.6, de gérer ses amis, qu'elle montre en ligne et invite dans sa partie depuis l'étape 2.8. La version d'origine n'est plus en ligne depuis l'étape 6.1: pour y jouer, extraire l'étiquette `v0.8.6`, puis `npm install` et `npm start`.

Première utilisation de Playwright sur une machine neuve: `pnpm exec playwright install chromium`.

## Conventions de code

- Commentaires et documentation en français, compréhensibles par une personne non technique.
- Pas d'emoji dans le code ni dans la documentation.
- Une fonction, une responsabilité.
- Dans chaque message de commit et chaque handoff, préciser quels fichiers ont changé et pourquoi.
- Le formatage est délégué au formateur, pas géré à la main.

## Comportements à préserver

Réglages de gameplay à couvrir par des tests de caractérisation avant toute modification.

1. Le score est un **stock, pas un cumul**: se faire capturer le remet à zéro. C'est ce qui fait la tension de fin de partie. Précision du 16 septembre 2026 (étape 7.3): en mode Chasse, les ninjas ne font pas le score; une proie marque en parcourant la carte et garde ses points quand elle est infectée, un traqueur marque par ses captures et ses vies restantes. En mode Massacre (étape 7.4), les points se gagnent en tuant et se rangent dans l'état: se faire tuer par un joueur en cède la moitié à son tueur. Précision du 18 septembre 2026 (étape 7.5): le Classique s'appelle désormais la **Horde** (identifiant `classique` inchangé); les ninjas ralliés à la suite y font un combo, dont la prime s'ajoute au score dans une réserve **qui se perd avec les ninjas à la capture**, sans aller au capteur: le score reste un stock. Précision du 25 septembre 2026 (étape 7.9): le x2 de l'Évadé double le score de qui le porte, et en Équipes celui de toute son équipe; il ne se range pas, seul le porteur l'est, et le score se déduit comme avant, puis double. Précision du 2 octobre 2026 (étape 7.11): une mine posée fait perdre 15 pour cent de ses ninjas à un adversaire, sans rien donner au poseur, et en Chasse 15 pour cent de sa distance parcourue à une proie, dont ses points se déduisent: rien de nouveau n'est rangé. Précision du 10 octobre 2026 (étape 7.20): en mode Among Ninjas, il n'y a pas de score en stock. La partie se gagne par camp, proies ou assassins, et la fin classe le camp vainqueur d'abord, puis chacun aux points de ses faits de jeu (tâche faite, cadavre signalé, bon vote, meurtre), qui ne se perdent pas.
2. Capturer un joueur transfère **tous** ses bots d'un coup. Précision du 16 septembre 2026 (étape 7.3): en mode Chasse, capturer une proie ne transfère rien, elle devient traqueur. En mode Massacre (étape 7.4), on ne capture plus: un coup de katana tue. Depuis l'étape 7.9, capturer ou tuer le porteur du x2 de l'Évadé transfère aussi le x2; un Black Ninja qui l'attrape le détruit. Précision du 10 octobre 2026 (étape 7.20): en mode Among Ninjas, on ne capture pas. Un assassin tue une proie au contact, qui devient fantôme et laisse un cadavre, et rien ne se transfère.
3. Un bot noir fait perdre 50 pour cent des points; un bot noir détruit en rapporte 15. Précision du 16 septembre 2026 (étape 7.4): en mode Massacre, ces 15 points sont multipliés par le combo, et seul le katana détruit un bot noir. En Horde (étape 7.5), la réserve de primes de combo perd la même part que les ninjas, et le combo retombe; les 15 points ne sont pas multipliés. Précision du 2 octobre 2026 (étape 7.11): une mine détruit aussi un bot noir pris dans son explosion, et ses 15 points vont au poseur, jamais multipliés, Massacre compris. Précision du 3 octobre 2026 (étape 7.1): en mode Tactique, un tir ne capture pas un bot noir, il le touche, et le troisième tir qu'il reçoit le détruit et rapporte ses 15 points au tireur, invincible ou non. Le mode Among Ninjas (étape 7.20) n'a pas de Black Ninjas.
4. Un malus ramassé frappe **les autres**, pas celui qui le ramasse. Précision du 16 septembre 2026 (étape 7.2): en mode Équipes, « les autres » sont l'équipe adverse, et les coéquipiers du ramasseur sont épargnés. En mode Chasse (étape 7.3), « les autres » sont l'autre camp, et un traqueur éliminé n'est pas frappé. Le Classique, le Tactique et le Massacre (étape 7.4) frappent tous les autres joueurs, sans changement: seul en Massacre, un malus ne frappe personne. Le mode Among Ninjas (étape 7.20) n'a ni bonus ni malus.
5. Vitesses relatives: joueur 3, bot 5, **bot noir 5**, bonus de vitesse x1,7, facteur mobile x2. Déjà corrigé quatre fois dans le legacy, très fragile. Correction du 13 août 2026: ce fichier et l'audit annonçaient 6 pour le bot noir. C'est faux. `BlackBot` lit `GAME_CONFIG.BOT_SPEED`, qui vaut 5, et le réglage `blackBotSpeed: 6` n'est lu nulle part. Vérifié et couvert par les tests de caractérisation. Décision du 13 août 2026: on garde 5, la vitesse réellement jouée depuis deux ans. Précision du 13 août 2026 (étape 1.1): ces nombres sont des distances par pas, et les pas n'ont pas la même durée. Un joueur avance de 3 toutes les 20 millisecondes, un bot de 5 toutes les 50: ramenés à la seconde, **le joueur va à 150 pixels par seconde et le bot à 100**, donc le joueur est le plus rapide. Ce sont ces vitesses par seconde que le moteur applique. Détail au défaut X17 de l'audit. Précision du 15 septembre 2026: le facteur mobile n'est pas porté; sur téléphone, le legacy allait réellement à 120 pixels par seconde (6 pixels toutes les 50 millisecondes), et le porteur du projet a choisi la même vitesse sur tous les appareils. **Changement du 18 septembre 2026 (étape 7.5), sur décision du porteur du projet: une vitesse commune de 150 pixels par seconde** aux joueurs, aux bots et aux bots noirs, hors bonus, dans tous les modes. Le bot ne va donc plus à 100: un bot noir lancé ne se distance plus sans bonus de vitesse. Les tests de caractérisation, qui observent le legacy, figent toujours 3 et 5 par pas. Précision du 10 octobre 2026 (étape 7.20): en Among Ninjas, un fantôme va 1,5 fois plus vite, 225 pixels par seconde, et traverse les murs.
6. Protection de 3 secondes au spawn, délai de 1 seconde entre deux captures.
7. Compte à rebours de 5 secondes, annulable jusqu'à 2 secondes.
8. Transfert de propriété du salon quand le propriétaire part.
9. Collisions dérivées d'une image `collision.png`, seuil de luminosité à 128. C'est du contenu, pas du code.
10. **Les durées de bonus se cumulent** au lieu de se remplacer: deux bonus de vitesse ramassés coup sur coup donnent vingt secondes. Confirmé comme voulu le 13 août 2026.
11. **Les bots se transmettent leur couleur au contact, mais seule une couleur de joueur se transmet.** Un troupeau rouge qui traverse un troupeau bleu le retourne. Un bot blanc, lui, ne repeint rien: il n'a pas de couleur à donner. Le legacy ne posait aucune condition, si bien que le blanc effaçait les scores par simple diffusion. Corrigé le 14 août 2026 sur décision du porteur du projet, défauts X20 et X30 de l'audit. C'est le seul écart de gameplay volontaire du portage. Précision du 14 septembre 2026 (étape 5.4): comme dans le legacy, les bots naissent d'une couleur tirée au sort, qui n'est celle d'aucun joueur; « couleur de joueur » veut dire la couleur d'un joueur présent dans la partie, si bien qu'un bot de couleur quelconque, repeint par une zone de chaos ou resté à la couleur d'un joueur parti ne repeint rien non plus. Défaut X36 de l'audit. Précision du 2 octobre 2026 (étape 5.8): cette couleur tirée n'est jamais trop sombre (luminance de 0,18 au moins), pour que seul le Black Ninja soit noir; le bleu de la palette devient `#3D7DFF`. Défaut X38. Précision du 6 octobre 2026 (étape 2.9), sur décision du porteur du projet: **en Chasse seulement, un PNJ naît de la couleur d'un joueur présent**, jamais de celle des traqueurs, pour que chaque proie ait des sosies, et les bots ne s'y transmettent plus leur couleur. Précision du 10 octobre 2026 (étape 7.20): en Among Ninjas, les joueurs portent douze couleurs nommées, les PNJ un gris réservé que personne ne porte, et rien ne se transmet au contact.

## Sécurité: la règle qui prime sur la caractérisation

Les tests de caractérisation figent le gameplay du legacy. **Ils ne figent jamais ses failles.** Un défaut de sécurité ne se caractérise pas, il se corrige par conception. L'étape 1.6 y est consacrée, et docs/audit/AUDIT-EXISTANT.md recense ce qui a été trouvé.

En cas de doute sur la nature d'un comportement (réglage de jeu ou faille), le caractériser et poser la question dans le handoff.

## Méthode de travail multi-sessions

Le contexte d'une conversation ne survit pas d'une session à l'autre. Seuls ce fichier et docs/ survivent.

**Le cadrage complet d'une session est dans docs/plan/PROTOCOLE.md**, section « Démarrage d'une session »: ordre de lecture, carte du contexte accumulé, et cadre permanent de travail (branche, legacy, rôle exact des tests de caractérisation, autorisation de commiter et pousser). Un prompt de démarrage n'a donc besoin d'indiquer que l'étape à exécuter. Si une session a manqué d'une information de cadrage, la corriger dans PROTOCOLE.md plutôt que de la remettre dans le prompt suivant.

- Début de session: lire le dernier handoff dans docs/handoffs/, puis la fiche de l'étape courante dans docs/plan/.
- Fin de session: écrire un handoff depuis docs/handoffs/_TEMPLATE.md, puis commiter.
- Entre deux étapes, repartir d'un contexte neuf avec `/clear`.
- Les handoffs écrits sont la source de vérité sur l'avancement, jamais la mémoire automatique.
- **Réconcilier avant d'exécuter.** Une fiche est un plan, pas un contrat figé. Si le dépôt diverge de ses hypothèses, mettre la fiche à jour et noter l'écart dans le handoff.
- **L'ordre d'exécution est celui de la section 3 de docs/plan/ROADMAP.md**, pas la numérotation des fiches. La ligne « prochaine action exacte » en fin de fiche suit la numérotation thématique: en cas de divergence, le ROADMAP fait foi.

Les règles d'enchaînement autonome et les conditions d'arrêt sont dans docs/plan/PROTOCOLE.md.

## Index

- Plan d'exécution et jalons: `docs/plan/ROADMAP.md`
- Enchaînement autonome: `docs/plan/PROTOCOLE.md`
- Fiches d'étape: `docs/plan/etape-X-Y.md`
- Stratégie de tests et contexte: `docs/plan-redemarrage-neon-ninja.md`
- Audit de l'existant: `docs/audit/AUDIT-EXISTANT.md`
- Journal de conception et décisions: `docs/design/README.md`
- Invariant de pureté: `.claude/rules/sim-purity.md`
- Mesures de charge et seuils de performance: `docs/mesures/charge-serveur.md`
- Ce qu'est une carte, et de quoi juger une carte nouvelle: `docs/mesures/etude-structures-de-carte.md`
- Concevoir ou juger une carte, en pratique: compétence `.claude/skills/conception-de-cartes/`
- Mise en ligne et exploitation de la production: `docs/deploiement.md`
- Surveillance de la fluidité en production (Grafana Cloud, alertes): `docs/deploiement.md`, section « Surveillance »; tableau et alertes dans `deploiement/grafana/`
