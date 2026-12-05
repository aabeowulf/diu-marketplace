# ==============================================================================
# DIU Marketplace — Hardened Multi-Stage Production Dockerfile
# Targets:
#   - migrator : Dedicated schema migration runner (contains prisma CLI + migrations)
#   - runner   : Production Next.js + worker runtime (prod + non-optional deps only;
#                copies generated .prisma client while excluding prisma CLI & devDeps)
# ==============================================================================
FROM node:22-alpine AS base
WORKDIR /app
ENV NEXT_TELEMETRY_DISABLED=1

FROM base AS deps
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

FROM deps AS builder
COPY . .
RUN npx prisma generate
RUN npm run build
RUN npm run build:worker

FROM deps AS migrator
COPY --from=builder /app/prisma ./prisma
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
ENV USE_PGLITE=false
CMD ["npx", "prisma", "migrate", "deploy"]

FROM base AS prod-deps
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --omit=optional --ignore-scripts
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma

FROM base AS runner
ENV NODE_ENV=production
ENV MEDIA_STORAGE_ROOT=/var/app/private-media-quarantine
RUN addgroup --system --gid 1001 nodejs && adduser --system --uid 1001 nextjs

COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=builder /app/public ./public
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/dist-worker ./dist-worker
COPY --from=builder /app/scripts/next-run.mjs ./scripts/next-run.mjs
COPY --from=builder /app/scripts/worker-run.mjs ./scripts/worker-run.mjs
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/package-lock.json ./package-lock.json
COPY --from=builder /app/DIU_Marketplace_API_Contract_OpenAPI_v1.2-draft.yaml ./DIU_Marketplace_API_Contract_OpenAPI_v1.2-draft.yaml

RUN mkdir -p /var/app/private-media-quarantine && chown -R nextjs:nodejs /var/app/private-media-quarantine
USER nextjs

EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD wget -qO- http://127.0.0.1:3000/api/v1/health || exit 1

CMD ["npm", "run", "start"]
