# syntax=docker/dockerfile:1

# ---- The pages: Vite builds the editor into server/web, and the drawing of the sheets for the server into server/drawing ----
FROM node:26-slim AS pages
WORKDIR /build/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --ignore-scripts --no-audit --no-fund
COPY server/package.json ../server/package.json
COPY frontend/ ./
RUN npm run build

# ---- The packages of the server, without those for development ----
FROM node:26-slim AS packages
WORKDIR /build
COPY server/package.json server/package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund

# ---- Runtime ----
FROM node:26-slim
ARG VERSION=unknown
LABEL org.opencontainers.image.title="Plugged" \
      org.opencontainers.image.version="$VERSION" \
      org.opencontainers.image.source="https://github.com/woutersamaey/plugged"
RUN useradd --system --uid 10001 --create-home plugged \
    && mkdir /data && chown plugged:plugged /data
WORKDIR /app/server
COPY --from=packages /build/node_modules ./node_modules
COPY server/package.json ./
COPY server/src ./src
# the server follows the same rules as the editor: it runs the same model
COPY frontend/src/app/projectDocument.js /app/frontend/src/app/projectDocument.js
COPY frontend/src/fonts /app/frontend/src/fonts
COPY frontend/src/i18n /app/frontend/src/i18n
COPY frontend/src/model /app/frontend/src/model
COPY frontend/src/symbols /app/frontend/src/symbols
COPY frontend/package.json /app/frontend/package.json
COPY --from=pages /build/frontend/node_modules/pako /app/frontend/node_modules/pako
COPY --from=pages /build/server/web ./web
COPY --from=pages /build/server/drawing ./drawing
ENV NODE_ENV=production \
    PLUGGED_DATABASE=/data/plugged.db \
    PORT=8080
USER plugged
VOLUME /data
# the server listens on $PORT (default 8080); publish it with -p <host>:<PORT>
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s CMD ["node", "-e", "fetch('http://127.0.0.1:' + process.env.PORT + '/api/info').then((answer) => process.exit(answer.ok ? 0 : 1), () => process.exit(1))"]
CMD ["node", "src/main.js"]
