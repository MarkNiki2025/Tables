FROM node:24-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
COPY shared/package.json shared/
COPY backend/package.json backend/
COPY frontend/package.json frontend/
RUN npm ci -w shared -w frontend --include-workspace-root --ignore-scripts
COPY tsconfig.base.json ./
COPY shared shared
COPY frontend frontend
RUN npm run build -w shared -w frontend

FROM nginx:stable-alpine
COPY docker/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/frontend/dist /usr/share/nginx/html
