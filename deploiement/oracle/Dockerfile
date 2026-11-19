# L'image du serveur de jeu sur la machine Oracle (etape 5.9).
#
# Elle se construit SUR LA MACHINE, a partir des sources du commit que la CI lui
# envoie (deploiement/oracle.ts): la machine est un processeur Arm, et la construire
# la evite d'emuler Arm sur les machines de GitHub. Le contexte de construction est
# l'archive du commit, sans historique git: la version arrive donc en argument.
#
# Le serveur ne sert pas de page (etape 5.13): la seule page publique est celle de
# Vercel. /etc/neon-ninja/environnement le redit, et l'emporte sur l'image.

FROM node:24-bookworm-slim

# corepack installe la version de pnpm du champ packageManager, sans poser de question.
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable

WORKDIR /jeu
COPY . .

# Le magasin de pnpm se garde d'une construction a l'autre: une mise a jour qui ne
# change pas les dependances ne les retelecharge pas.
RUN --mount=type=cache,id=pnpm,target=/root/.cache/pnpm \
    pnpm config set store-dir /root/.cache/pnpm/store \
    && pnpm install --frozen-lockfile \
    && pnpm exec tsc --build

ARG VERSION_DU_JEU
RUN test -n "$VERSION_DU_JEU"

# Le serveur n'ecoute que la machine elle-meme (reseau de l'hote, voir neon-ninja.sh):
# seul Caddy le joint. Joint directement, il croirait un X-Forwarded-For ecrit par
# n'importe qui (audit de securite du 19 novembre 2026).
ENV NODE_ENV=production \
    SERVIR_LA_PAGE=non \
    ADRESSE_D_ECOUTE=127.0.0.1 \
    VERSION_DU_JEU=$VERSION_DU_JEU

# Le serveur ne tourne pas en administrateur.
USER node

# Comme sur Render: les migrations de la base d'abord, puis le serveur.
CMD ["sh", "-c", "node packages/server/dist/base/migrer.js && exec node packages/server/dist/principal.js"]
