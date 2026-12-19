FROM node:24-bookworm-slim AS web
RUN --mount=type=bind,source=client,target=/source \
    --mount=type=secret,id=npm_ca \
    if [ -s /run/secrets/npm_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; fi; \
    cd /tmp && cp -R /source ./web && cd web && \
    npm ci --no-fund --no-audit && npm run build && mv dist /dist

FROM node:24-bookworm-slim AS dependencies
RUN --mount=type=bind,source=server/package.json,target=/server/package.json \
    --mount=type=bind,source=server/package-lock.json,target=/server/package-lock.json \
    --mount=type=secret,id=npm_ca \
    if [ -s /run/secrets/npm_ca ]; then export NODE_EXTRA_CA_CERTS=/run/secrets/npm_ca; fi; \
    apt-get update && apt-get install -y --no-install-recommends python3 make g++ ca-certificates && \
    cd /server && npm_config_nodedir=/usr/local npm ci --omit=dev --no-fund --no-audit

FROM node:24-bookworm-slim AS runtime
ARG MEDIA_TOOLS=1
RUN --mount=type=bind,target=/source \
    --mount=type=bind,from=web,source=/dist,target=/web \
    --mount=type=bind,from=dependencies,source=/server/node_modules,target=/dependencies \
    set -eu; \
    tools=""; \
    if [ "$MEDIA_TOOLS" = 1 ]; then tools="ffmpeg tesseract-ocr tesseract-ocr-por unzip poppler-utils"; fi; \
    apt-get update && apt-get install -y --no-install-recommends ca-certificates $tools; \
    rm -rf /var/lib/apt/lists/*; \
    install -d -m 0700 -o node -g node /data /uploads /backups; \
    mkdir -p /app/client /app/server; \
    cp -R /web /app/client/dist; \
    cp -R /dependencies /app/server/node_modules; \
    cp /source/package.json /app/; \
    cp -R /source/server/package.json /source/server/src /app/server; \
    chmod -R a+rX /app
WORKDIR /app
ENV NODE_ENV=production PORT=3001 PILOT_HOST=0.0.0.0 PILOT_DATA_DIR=/data PILOT_UPLOAD_DIR=/uploads \
    PILOT_INVITE_ONLY=1 DATATREE_FFMPEG=${MEDIA_TOOLS} DATATREE_OCR_LANGUAGE=por
USER node
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=6s --start-period=15s --retries=3 \
    CMD ["node","-e","fetch('http://127.0.0.1:3001/api/health',{signal:AbortSignal.timeout(4000)}).then(async r=>{if(!r.ok||!(await r.json()).ok)process.exit(1)}).catch(()=>process.exit(1))"]
CMD ["node", "server/src/pilot.js"]
