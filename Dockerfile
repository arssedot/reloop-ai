FROM node:24-bookworm-slim
WORKDIR /app
RUN mkdir data && chown node:node data
COPY package.json catalog.json *.mjs *.html *.js style.css brand.png food.png ./
ENV HOST=0.0.0.0 PORT=3000 DB_PATH=data/reloop.sqlite DEMO_MODE=0
USER node
EXPOSE 3000
VOLUME ["/app/data"]
CMD ["node", "server.mjs"]
