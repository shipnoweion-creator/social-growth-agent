FROM node:22-bookworm-slim AS base
RUN corepack enable && corepack prepare pnpm@9.15.4 --activate
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml ./
RUN pnpm install --frozen-lockfile

FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN pnpm build

FROM base AS runtime
ENV NODE_ENV=production
COPY --from=deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY package.json pnpm-lock.yaml ./
COPY config ./config
COPY drizzle ./drizzle
VOLUME ["/app/data", "/app/logs"]
EXPOSE 4173
# Default: serve the review dashboard. Override the command for CLI jobs, e.g.
#   docker compose run --rm sga node dist/apps/cli/index.js report
CMD ["node", "dist/apps/cli/index.js", "serve"]
