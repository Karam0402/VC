# syntax=docker/dockerfile:1.7
# Food & Bakery ERP API for Render (render.yaml at the repository root).
# This image keeps the workspace (with the Prisma CLI and seed script) next to the built
# API, and runs migrations and the seed each time it starts, then the API. Render's free
# plan has no pre-deploy step, so starting is the one place to do it. Both are quick when
# there is nothing to change: migrate skips applied migrations, and the seed only adds
# missing reference data and the first owner.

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
CMD ["sh", "-c", "pnpm --filter @erp/database db:deploy && pnpm --filter @erp/database db:seed && exec node --enable-source-maps apps/api/dist/main.js"]
