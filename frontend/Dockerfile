# Built from the audit-server folder (see docker-compose.yml): the UI uses the API types from backend/types.ts.
FROM node:24-slim AS build
WORKDIR /app
COPY backend/types.ts backend/
COPY frontend frontend
WORKDIR /app/frontend
RUN npm ci && npm run build

FROM nginx:alpine
COPY frontend/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /app/frontend/dist /usr/share/nginx/html
