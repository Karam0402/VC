# Deployment (planned for Phase 11)

Target layout for production, recorded now so earlier phases stay compatible with it.

| Component | Plan |
|---|---|
| API + workers | Docker image built in CI, run as 2+ containers behind an HTTPS load balancer (AWS ECS Fargate / Render / Railway, Mumbai region) |
| Web apps | Vercel or the same container platform; customer site on the main domain, admin on `admin.` subdomain |
| Database | Managed PostgreSQL 16 with automated daily snapshots, point-in-time recovery, encryption at rest |
| Redis | Managed Redis 7 (TLS) |
| Media | Cloudinary or S3 + CloudFront |
| Mobile | Expo EAS Build and Submit to Play Store and App Store; EAS Update for OTA JS fixes |
| Secrets | Platform secret manager (AWS Secrets Manager / Doppler); never in git or client bundles |
| Monitoring | Sentry (API, web, mobile), uptime checks on `/health/ready`, log aggregation, alerting on 5xx rate and queue backlog |

Release order: build images → `prisma migrate deploy` → roll API → roll web. Migrations must stay backward compatible with the previous API version (expand, then contract).

Backups: managed snapshots daily + weekly `pg_dump -Fc` to separate storage; monthly restore drill on staging.
