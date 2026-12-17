# Build from the repo root:  docker build -f apps/bot/Dockerfile .
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY apps/bot/package.json apps/bot/
COPY apps/dashboard/package.json apps/dashboard/
RUN npm ci -w @arabyte/bot
COPY tsconfig.base.json ./
COPY packages/core packages/core
COPY apps/bot apps/bot
RUN npm run build -w @arabyte/bot

FROM node:22-bookworm-slim
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
COPY packages/core/package.json packages/core/
COPY apps/bot/package.json apps/bot/
COPY apps/dashboard/package.json apps/dashboard/
RUN npm ci -w @arabyte/bot --omit=dev && npm cache clean --force
# dist holds the bundled bot, the SQL migrations and the card fonts.
COPY --from=build /app/apps/bot/dist apps/bot/dist
USER node
WORKDIR /app/apps/bot
CMD ["node", "dist/index.js"]
