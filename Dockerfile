# Chasse au CFA — image prête à déployer (Render, Railway, Fly.io, un VPS…).
#
#   docker build -t chasse-au-cfa .
#   docker run -p 3000:3000 -v chasse-data:/data -e ADMIN_TOKEN=un-secret-long chasse-au-cfa
#
# ⚠️ Le volume /data contient la base (profils, points ET les vrais codes des papiers imprimés).
#    Il doit être persistant et ne jamais être réinitialisé pendant la chasse.

# --- 1. dépendances (better-sqlite3 : binaire précompilé, sinon compilation avec ces outils)
FROM node:22-bookworm-slim AS deps
WORKDIR /app
RUN apt-get update \
 && apt-get install -y --no-install-recommends python3 make g++ \
 && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# --- 2. image finale, sans outils de compilation
FROM node:22-bookworm-slim
ENV NODE_ENV=production \
    PORT=3000 \
    DATA_DIR=/data
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY package.json ./
COPY server ./server
COPY public ./public
RUN mkdir -p /data && chown -R node:node /data /app
USER node
VOLUME ["/data"]
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server/index.js"]
