# Stone AIO production image (Phase 6). Canonical deploy: Railway
# (railway.json) building this Dockerfile. See docs/runbooks/deploy.md.
# ── Stage 1: Build ────────────────────────────────────────────────────────────
FROM node:20-slim AS builder
WORKDIR /app
# OpenSSL is required for Prisma engine platform detection
# (debian-openssl-3.0.x) and at runtime by the query engine .so;
# ca-certificates for the engine download during install.
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
# Scripts MUST run here: @prisma/engines' postinstall downloads the
# schema-engine (prisma migrate deploy) + libquery-engine binaries into
# node_modules/@prisma/engines. With --ignore-scripts they never ship,
# and migrate deploy tries to download the schema engine at container
# startup into a root-owned /app as USER node -> healthcheck failure
# (Railway deploy failure 2026-12-17). Engines are copied to the runner.
RUN npm ci
COPY . .
ARG VITE_CLERK_PUBLISHABLE_KEY
ARG VITE_FEATURE_ASSISTANT=true
ARG VITE_DISCORD_INVITE_URL
ARG VITE_APP_URL
ARG VITE_SENTRY_DSN
ARG VITE_API_BASE_URL
ARG VITE_APP_VERSION
ARG VITE_GOOGLE_SSO_ENABLED
ENV VITE_CLERK_PUBLISHABLE_KEY=$VITE_CLERK_PUBLISHABLE_KEY \
    VITE_FEATURE_ASSISTANT=$VITE_FEATURE_ASSISTANT \
    VITE_DISCORD_INVITE_URL=$VITE_DISCORD_INVITE_URL \
    VITE_APP_URL=$VITE_APP_URL \
    VITE_SENTRY_DSN=$VITE_SENTRY_DSN \
    VITE_API_BASE_URL=$VITE_API_BASE_URL \
    VITE_APP_VERSION=$VITE_APP_VERSION \
    VITE_GOOGLE_SSO_ENABLED=$VITE_GOOGLE_SSO_ENABLED
RUN npx prisma generate && npm run build
# Fail the BUILD (loudly, here) if the engines migrate/runtime need are
# missing, instead of failing the Railway healthcheck at startup.
RUN test -x node_modules/@prisma/engines/schema-engine-debian-openssl-3.0.x \
 && test -f node_modules/.prisma/client/libquery_engine-debian-openssl-3.0.x.so.node \
 && node_modules/@prisma/engines/schema-engine-debian-openssl-3.0.x --version

# ── Stage 2: Production runtime ───────────────────────────────────────────────
FROM node:20-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
# libssl3 (via openssl) is linked by the Prisma query engine .so and the
# schema-engine binary; ca-certificates for outbound HTTPS (Qwen/Gmail/
# Stripe/Clerk). node:20-slim ships neither.
RUN apt-get update \
 && apt-get install -y --no-install-recommends openssl ca-certificates \
 && rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
# prisma + tsx are production dependencies (pinned by lockfile): the
# runtime migrates and executes TypeScript without fetching anything.
# --ignore-scripts is safe HERE only because the engine binaries are
# copied from the builder below (asserted executable right after).
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma/engines ./node_modules/@prisma/engines
RUN test -x node_modules/@prisma/engines/schema-engine-debian-openssl-3.0.x \
 && test -f node_modules/.prisma/client/libquery_engine-debian-openssl-3.0.x.so.node
# Point the Prisma CLI at the shipped schema engine explicitly so
# `prisma migrate deploy` never attempts a runtime download.
ENV PRISMA_SCHEMA_ENGINE_BINARY=/app/node_modules/@prisma/engines/schema-engine-debian-openssl-3.0.x
COPY --from=builder /app/public ./public
COPY server.ts tsconfig.json tsconfig.server.json ./
COPY api ./api
COPY infrastructure ./infrastructure
COPY prisma ./prisma
COPY packages ./packages
# src MUST ship: the server runs TypeScript via tsx and api/ imports
# runtime code from src/ (email-marketing -> src/lib/
# emailDeliverabilityUtils; workflow-engine -> src/types/automation).
# Without it the container crashes ERR_MODULE_NOT_FOUND at startup and
# the healthcheck never responds (Railway deploy failure 2026-12-18).
# types/ is .d.ts-only but tsconfig.server.json includes it; ship it so
# the runner tree matches the server tsconfig surface.
COPY src ./src
COPY types ./types
COPY scripts/db-backup.sh scripts/db-restore.sh ./scripts/
# Fail the BUILD if the runtime import surface is incomplete, instead
# of crash-looping the healthcheck: the two src modules api/ imports at
# runtime must load under tsx, and the static/dist trees server.ts
# serves must exist. No DB/secrets needed for these checks.
RUN test -f dist/index.html \
 && test -d public/widget \
 && test -f src/types/automation.ts \
 && ./node_modules/.bin/tsx -e "import('./src/lib/emailDeliverabilityUtils.ts').then(m=>{if(typeof m.isWithinSendingWindow!=='function')process.exit(1)}).catch(()=>process.exit(1))"
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# exec so Node (via tsx) receives SIGTERM directly for graceful shutdown.
CMD ["sh", "-c", "if [ -z \"$DATABASE_URL\" ]; then echo 'FATAL: DATABASE_URL is not set. Set it on the Railway service (reference the Postgres service in the SAME project) and redeploy. Server not started.' >&2; exit 1; fi; ./node_modules/.bin/prisma migrate deploy && exec ./node_modules/.bin/tsx server.ts"]
