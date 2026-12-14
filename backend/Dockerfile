# Built from the audit-server folder (see docker-compose.yml).
# server.ts uses only Node built-ins: no npm install, Node strips the types itself.
FROM node:24-slim
WORKDIR /app
ENV HOST=0.0.0.0 PORT=8090
COPY backend/package.json backend/server.ts backend/types.ts ./
RUN mkdir data && chown node:node data
USER node
EXPOSE 8090
CMD ["node", "server.ts"]
