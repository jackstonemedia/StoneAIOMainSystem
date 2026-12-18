# Stone AIO production image (Phase 6). Canonical deploy: Railway
# (railway.json) building this Dockerfile. See docs/runbooks/deploy.md.
# ── Stage 1: Build ────────────────────────────────────────────────────────────
FROM node:20-slim AS builder
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts
COPY . .
ARG VITE_CLERK_PUBLISHABLE_KEY
ARG VITE_FEATURE_ASSISTANT=true
ARG VITE_DISCORD_INVITE_URL
ARG VITE_APP_URL
ARG VITE_SENTRY_DSN
ARG VITE_API_BASE_URL
ARG VITE_APP_VERSION
ENV VITE_CLERK_PUBLISHABLE_KEY=$VITE_CLERK_PUBLISHABLE_KEY \
    VITE_FEATURE_ASSISTANT=$VITE_FEATURE_ASSISTANT \
    VITE_DISCORD_INVITE_URL=$VITE_DISCORD_INVITE_URL \
    VITE_APP_URL=$VITE_APP_URL \
    VITE_SENTRY_DSN=$VITE_SENTRY_DSN \
    VITE_API_BASE_URL=$VITE_API_BASE_URL \
    VITE_APP_VERSION=$VITE_APP_VERSION
RUN npx prisma generate && npm run build

# ── Stage 2: Production runtime ───────────────────────────────────────────────
FROM node:20-slim AS runner
WORKDIR /app
ENV NODE_ENV=production
COPY package.json package-lock.json ./
# prisma + tsx are production dependencies (pinned by lockfile): the
# runtime migrates and executes TypeScript without fetching anything.
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/public ./public
COPY server.ts tsconfig.json tsconfig.server.json ./
COPY api ./api
COPY infrastructure ./infrastructure
COPY prisma ./prisma
COPY packages ./packages
COPY scripts/db-backup.sh scripts/db-restore.sh ./scripts/
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||4000)+'/api/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# exec so Node (via tsx) receives SIGTERM directly for graceful shutdown.
CMD ["sh", "-c", "if [ -z \"$DATABASE_URL\" ]; then echo 'FATAL: DATABASE_URL is not set. Set it on the Railway service (reference the Postgres service in the SAME project) and redeploy. Server not started.' >&2; exit 1; fi; ./node_modules/.bin/prisma migrate deploy && exec ./node_modules/.bin/tsx server.ts"]
