# Nod server. Build from the repo root (the server imports ../shared/protocol.ts):
#   docker build -t nod-server .
#   docker run -p 8787:8787 -e TELEGRAM_BOT_TOKEN=... -e NOD_API_KEY=... nod-server
FROM node:22-slim

WORKDIR /app
COPY server/package.json server/package-lock.json ./server/
# tsx runs the TypeScript sources directly, so dev dependencies are needed at runtime.
RUN cd server && npm ci && npm cache clean --force

COPY shared ./shared
COPY server/src ./server/src
COPY server/tsconfig.json ./server/

WORKDIR /app/server
ENV PORT=8787 NOD_DATA_DIR=/app/server/data
RUN mkdir -p /app/server/data && chown node:node /app/server/data
EXPOSE 8787
USER node
CMD ["npx", "tsx", "src/index.ts"]
