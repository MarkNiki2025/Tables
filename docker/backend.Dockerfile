FROM node:24-slim AS base
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/

FROM base AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl && rm -rf /var/lib/apt/lists/*
COPY tsconfig.base.json ./
COPY backend/tsconfig.json backend/prisma.config.ts backend/
COPY backend/prisma backend/prisma
RUN npm ci -w shared -w backend --include-workspace-root
COPY shared shared
COPY backend backend
RUN npm run build -w shared -w backend

FROM build AS migrate
WORKDIR /app/backend
USER node
CMD ["npx", "--no-install", "prisma", "migrate", "deploy"]

FROM base AS dependencies
RUN npm ci -w shared -w backend --omit=dev --omit=optional --omit=peer --ignore-scripts

FROM dependencies AS runtime
ENV NODE_ENV=production
COPY --from=build /app/shared/dist shared/dist
COPY --from=build /app/backend/dist backend/dist
USER node
EXPOSE 3000
CMD ["node", "backend/dist/main.js"]
