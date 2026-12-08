# syntax=docker/dockerfile:1.7
# Food & Bakery ERP API for Render (render.yaml at the repository root).
# Render can't pick a stage of a multi-stage Dockerfile, so this image keeps the
# workspace (with the Prisma CLI and seed script) next to the built API. That lets
# Render's pre-deploy command run migrations and the seed before each release:
#   pnpm --filter @erp/database db:deploy && pnpm --filter @erp/database db:seed
# The seed only adds missing reference data and the first owner, so it is safe to repeat.

ARG NODE_IMAGE=node:22-bookworm-slim
FROM ${NODE_IMAGE}
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
WORKDIR /repo
COPY . .
RUN pnpm install --frozen-lockfile --filter "@erp/api..." \
 && DATABASE_URL=postgresql://build:build@localhost:5432/build pnpm db:generate \
 && pnpm --filter @erp/api build
ENV NODE_ENV=production PORT=4000
USER node
EXPOSE 4000
CMD ["node", "--enable-source-maps", "apps/api/dist/main.js"]
