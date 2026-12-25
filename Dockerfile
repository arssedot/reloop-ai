FROM node:24-bookworm-slim
WORKDIR /app

COPY package.json ./
COPY src/ ./src/
COPY public/ ./public/
COPY fixtures/forecast.json fixtures/catalog.json fixtures/demand.json ./fixtures/
COPY scripts/setup-telegram.mjs ./scripts/
RUN install -d -o node -g node /app/data

ENV NODE_ENV=production HOST=0.0.0.0 PORT=3000
USER node
EXPOSE 3000
VOLUME ["/app/data"]
HEALTHCHECK --interval=15s --timeout=5s --start-period=5s \
  CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/healthz').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"]
CMD ["node", "src/main.mjs"]
