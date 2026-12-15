# syntax=docker/dockerfile:1

FROM node:24-slim AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1
# Fetch pnpm (and the native binary it pulls on first run) into this layer so the
# deps and build stages don't each download it.
# Keep in step with "packageManager" in package.json; a mismatch only costs a download.
ARG PNPM_VERSION=12.18.0
RUN corepack enable && corepack install -g pnpm@${PNPM_VERSION} && pnpm --version
WORKDIR /app

# --- Install dependencies (cached unless the lockfile changes) ---
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile

# --- Build ---
FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# NEXT_PUBLIC_* values are inlined into the bundle at build time. They are passed as
# build secrets so they never land in image layers, ENV, or build-arg metadata.
# Secret contents are not part of the cache key: rebuild with --no-cache after changing them.
# The image build skips the type check. CI runs `pnpm typecheck` on every pull request and push to
# main; the deploy workflow does not wait for it.
ENV SKIP_TYPECHECK=1
RUN --mount=type=secret,id=NEXT_PUBLIC_SUPABASE_URL,env=NEXT_PUBLIC_SUPABASE_URL,required=true \
    --mount=type=secret,id=NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,env=NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,required=true \
    pnpm build

# --- Runtime: only the standalone server, static assets and public files ---
FROM node:24-slim AS runner
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
