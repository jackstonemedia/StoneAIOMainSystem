# ── Stage 1: Build ────────────────────────────────────────────────────────────
FROM node:20-slim AS builder

WORKDIR /app

# Copy package files first for layer caching
COPY package.json package-lock.json ./

# Install ALL deps (needed for vite build + prisma generate)
RUN npm install

# Copy source
COPY . .
ARG VITE_CLERK_PUBLISHABLE_KEY
ARG VITE_FEATURE_ASSISTANT
ARG VITE_DISCORD_INVITE_URL
ARG VITE_APP_URL
ARG VITE_SENTRY_DSN
ENV VITE_CLERK_PUBLISHABLE_KEY=$VITE_CLERK_PUBLISHABLE_KEY VITE_FEATURE_ASSISTANT=$VITE_FEATURE_ASSISTANT VITE_DISCORD_INVITE_URL=$VITE_DISCORD_INVITE_URL VITE_APP_URL=$VITE_APP_URL VITE_SENTRY_DSN=$VITE_SENTRY_DSN

# Generate Prisma client + build Vite frontend
RUN npx prisma generate
RUN npm run build

# ── Stage 2: Production runtime ───────────────────────────────────────────────
FROM node:20-slim AS runner

WORKDIR /app

# Install only production dependencies
COPY package.json package-lock.json ./
RUN npm ci --omit=dev

# Copy built frontend and server source
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma ./node_modules/@prisma

# Copy server source files needed at runtime
COPY server.ts ./
COPY tsconfig.json tsconfig.server.json ./
COPY api ./api
COPY infrastructure ./infrastructure
COPY prisma ./prisma
COPY packages ./packages

# Re-install tsx for runtime TypeScript execution (dev dep)
RUN npm install --no-save tsx

EXPOSE 4000
ENV NODE_ENV=production

CMD ["sh", "-c", "npx prisma migrate deploy && npx tsx server.ts"]
