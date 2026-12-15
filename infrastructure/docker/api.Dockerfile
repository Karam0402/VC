# syntax=docker/dockerfile:1.7
# Food & Bakery ERP API. Build from the repository root:
#   docker build -f infrastructure/docker/api.Dockerfile -t erp-api .
# Targets:
#   runtime (default)  the API: node dist/main.js on port 4000, runs as a non-root user
#   migrate            applies pending migrations (pnpm db:deploy) once per release, before the new API starts
# The database is SQL Server, reached through Microsoft ODBC Driver 18 (msnodesqlv8), installed in `odbc`.
# The API handles SIGTERM itself (graceful shutdown), so it can run as PID 1.

ARG NODE_IMAGE=node:22-bookworm-slim
FROM ${NODE_IMAGE} AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
WORKDIR /repo

# Microsoft ODBC Driver 18 for SQL Server, needed at runtime by the msnodesqlv8 driver.
FROM ${NODE_IMAGE} AS odbc
RUN apt-get update && apt-get install -y --no-install-recommends curl gnupg ca-certificates unixodbc \
 && curl -fsSL https://packages.microsoft.com/keys/microsoft.asc | gpg --dearmor -o /usr/share/keyrings/microsoft-prod.gpg \
 && echo "deb [arch=amd64,arm64 signed-by=/usr/share/keyrings/microsoft-prod.gpg] https://packages.microsoft.com/debian/12/prod bookworm main" > /etc/apt/sources.list.d/mssql-release.list \
 && apt-get update && ACCEPT_EULA=Y apt-get install -y --no-install-recommends msodbcsql18 \
 && apt-get purge -y curl gnupg && apt-get autoremove -y && rm -rf /var/lib/apt/lists/*

FROM base AS build
COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --filter "@erp/api..."
RUN DATABASE_URL="Server=build;Database=build" pnpm db:generate && pnpm --filter @erp/api build
# A self-contained folder with only production dependencies.
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm --filter @erp/api deploy --prod --legacy /out \
 && cp -r apps/api/dist /out/dist

FROM odbc AS migrate
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
COPY --from=build /repo /repo
WORKDIR /repo/packages/database
USER node
CMD ["pnpm", "db:deploy"]

FROM odbc AS runtime
ENV NODE_ENV=production PORT=4000
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/v1/health/live').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "--enable-source-maps", "dist/main.js"]
