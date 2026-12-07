# syntax=docker/dockerfile:1.7
# Customer website or staff admin (Next.js standalone server). Build from the repository root:
#   docker build -f infrastructure/docker/web.Dockerfile --build-arg APP=customer \
#     --build-arg NEXT_PUBLIC_SITE_URL=https://shop.example.in --build-arg NEXT_PUBLIC_STORE_NAME="Your Bakery" -t erp-web-customer .
#   docker build -f infrastructure/docker/web.Dockerfile --build-arg APP=admin -t erp-web-admin .
# NEXT_PUBLIC_* values are public and fixed at build time, so each environment builds its own image.
# API_ORIGIN is where the browser's /api/v1 calls are forwarded inside the private network. The
# forwarding rule is fixed at build time too; the default matches the service name in infrastructure/aws.

ARG NODE_IMAGE=node:22-bookworm-slim
FROM ${NODE_IMAGE} AS build
ARG APP=customer
ARG NEXT_PUBLIC_SITE_URL
ARG NEXT_PUBLIC_STORE_NAME
ARG NEXT_PUBLIC_GOOGLE_CLIENT_ID
ARG API_ORIGIN=http://api.erp.local:4000
ENV API_ORIGIN=$API_ORIGIN \
     PNPM_HOME=/pnpm PATH=/pnpm:$PATH CI=true NEXT_TELEMETRY_DISABLED=1 \
    NEXT_PUBLIC_SITE_URL=$NEXT_PUBLIC_SITE_URL NEXT_PUBLIC_STORE_NAME=$NEXT_PUBLIC_STORE_NAME NEXT_PUBLIC_GOOGLE_CLIENT_ID=$NEXT_PUBLIC_GOOGLE_CLIENT_ID
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
WORKDIR /repo
COPY . .
RUN --mount=type=cache,id=pnpm,target=/pnpm/store pnpm install --frozen-lockfile --filter "@erp/web-${APP}..."
RUN pnpm --filter "@erp/web-${APP}" build \
 && mkdir -p /out \
 && cp -r apps/web/${APP}/.next/standalone/. /out/ \
 && mkdir -p /out/apps/web/${APP}/.next \
 && cp -r apps/web/${APP}/.next/static /out/apps/web/${APP}/.next/static \
 && if [ -d apps/web/${APP}/public ]; then cp -r apps/web/${APP}/public /out/apps/web/${APP}/public; fi

FROM ${NODE_IMAGE} AS runtime
ARG APP=customer
ARG API_ORIGIN=http://api.erp.local:4000
ENV API_ORIGIN=$API_ORIGIN NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0 APP_DIR=apps/web/${APP}
WORKDIR /app
COPY --from=build --chown=node:node /out ./
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=3s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))"
CMD ["sh", "-c", "exec node $APP_DIR/server.js"]
