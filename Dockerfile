# syntax=docker/dockerfile:1.7
# Gateway image: runs the TypeScript sources with tsx (no build step), state in /data (SQLite).
FROM node:24-slim@sha256:f3690d9da7fcdea20facb2f14f08cbd0f6e442164d8b4bae44f11e850597b48f

RUN npm install -g pnpm@12.5.1 && npm cache clean --force
WORKDIR /app

# Manifests first for a cacheable install layer.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# pnpm patches (@x402/evm: non-canonical batch-settlement / auth-capture deployments, for Tachi).
COPY patches ./patches
COPY packages/core/package.json packages/core/
COPY packages/rails/package.json packages/rails/
COPY packages/sdk/package.json packages/sdk/
COPY packages/ens/package.json packages/ens/
COPY apps/gateway/package.json apps/gateway/
RUN pnpm install --frozen-lockfile --filter "@copay/gateway..." --filter "copay" && pnpm store prune

COPY tsconfig.json ./
COPY packages ./packages
COPY apps/gateway ./apps/gateway
COPY deployments ./deployments

ARG REVISION=unknown
LABEL org.opencontainers.image.revision=$REVISION
ENV NODE_ENV=production COPAY_DB=/data/copay.sqlite PORT=8402
RUN mkdir -p /data && chown node:node /data
USER node
VOLUME /data
EXPOSE 8402
HEALTHCHECK --interval=15s --timeout=5s --retries=4 --start-period=40s \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8402)+'/').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"
CMD ["node", "--import", "tsx", "apps/gateway/src/index.ts"]
