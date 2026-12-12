# syntax=docker/dockerfile:1

# The runtime (Alpine, FFmpeg, Bun) lives in a separate base image so app
# changes only rebuild the small frontend and dependency layers:
#
#   docker build -f docker/base.Dockerfile -t image-walker-base:local .
#   docker build --build-arg BASE_IMAGE=image-walker-base:local -t image-walker:local .
#
# The default points at the published base image.
ARG BASE_IMAGE=ghcr.io/delfianto/image-walker-base:latest

FROM oven/bun:1.4.5-alpine AS bun

FROM node:26-alpine AS frontend
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app
COPY package.json bun.lock ./
RUN --mount=type=cache,target=/root/.bun/install/cache bun install --frozen-lockfile
COPY . .
RUN bun run build

FROM bun AS production-deps
WORKDIR /app
COPY package.json bun.lock ./
# Sharp uses its bundled musl binaries. The Vue dependencies are already bundled in dist.
RUN --mount=type=cache,target=/root/.bun/install/cache bun install --frozen-lockfile --production --ignore-scripts

FROM ${BASE_IMAGE}

LABEL org.opencontainers.image.title="Image Walker" \
      org.opencontainers.image.source="https://github.com/delfianto/image-walker" \
      org.opencontainers.image.description="A self-hosted gallery for images and videos"

WORKDIR /app
COPY --from=production-deps /app/node_modules ./node_modules
COPY --from=frontend /app/dist ./dist
COPY server/index.ts server/library.ts server/generation.ts server/generation-index.ts server/metadata.ts server/video.ts ./server/
COPY shared/library.ts shared/gallery-route.ts ./shared/

USER 1000:1000
CMD ["bun", "server/index.ts"]
