# syntax=docker/dockerfile:1.7
# One Dockerfile for every Node service in the monorepo:
#   docker build -f docker/node-service.Dockerfile --build-arg APP=api -t mentroo-api .
# APP is the folder name under apps/ (api | collab).

ARG NODE_VERSION=24-alpine

FROM node:${NODE_VERSION} AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH COREPACK_ENABLE_DOWNLOAD_PROMPT=0 TURBO_TELEMETRY_DISABLED=1
RUN corepack enable
WORKDIR /repo

# 1. Prune the monorepo to just this app and its workspace dependencies.
FROM base AS pruner
ARG APP
COPY . .
RUN pnpm dlx turbo@2.11.10 prune @mentroo/${APP} --docker

# 2. Install (cached by lockfile), build, then produce a self-contained production folder.
FROM base AS builder
ARG APP
COPY --from=pruner /repo/out/json/ .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm install --frozen-lockfile --ignore-scripts
COPY --from=pruner /repo/out/full/ .
# Run turbo directly, not through pnpm: a pnpm parent marks its children with
# pnpm_config_verify_deps_before_run="false", which pnpm 10 reads as truthy, so every parallel
# `pnpm run build` re-checks node_modules and rewrites the shared workspace-state file (non-atomic
# write). Concurrent builds then read it half-written: "Unexpected end of JSON input".
RUN ./node_modules/.bin/turbo run build --filter=@mentroo/${APP}
RUN --mount=type=cache,id=pnpm,target=/pnpm/store \
    pnpm deploy --filter=@mentroo/${APP} --prod --legacy --ignore-scripts /prod

# 3. Minimal runtime image: no pnpm, no sources, non-root user.
FROM node:${NODE_VERSION} AS runner
ARG GIT_SHA=dev
ARG APP
ENV NODE_ENV=production SERVICE_VERSION=${GIT_SHA} SERVICE_NAME=${APP}
WORKDIR /app
RUN apk add --no-cache tini && addgroup -S app && adduser -S app -G app
COPY --from=builder --chown=app:app /prod .
USER app
# tini forwards SIGTERM so graceful shutdown / socket draining works.
ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "--enable-source-maps", "dist/index.js"]
