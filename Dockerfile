FROM node:24-alpine

ENV NODE_ENV=production \
    PORT=4173 \
    DATABASE_PATH=/var/lib/sokofresh/sokofresh.sqlite

WORKDIR /app
COPY --chown=node:node package.json README.md index.html styles.css dashboard.css app.js ./
COPY --chown=node:node src ./src
COPY --chown=node:node data ./data

RUN mkdir -p /var/lib/sokofresh && chown -R node:node /var/lib/sokofresh /app
USER node
EXPOSE 4173

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4173) + '/api/health').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "src/server.mjs"]
