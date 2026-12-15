# Deployment

| What | Where |
|---|---|
| Simple hosting: Vercel (websites) + Render (API, database) on velvetcrust.in | `docs/setup/DEPLOY-VERCEL-RENDER.md`, `render.yaml` |
| Container images (API, migrations, website, admin) | `infrastructure/docker/api.Dockerfile`, `infrastructure/docker/web.Dockerfile` |
| AWS infrastructure (Mumbai) and go-live setup | `infrastructure/aws/README.md` |
| Deploy pipeline (staging on merge, production on approval) | `.github/workflows/deploy.yml` |
| Backup and restore drill scripts | `infrastructure/scripts/` |
| Runbooks: deploy, rollback, restore, incidents | `docs/runbooks/RUNBOOKS.md` |
| Mobile app store release | `docs/release/APP-STORE-RELEASE.md` |

Release order: build images → `prisma migrate deploy` (one-off task) → roll API → roll websites. Migrations must work with the previous API version too (add first, remove in a later release).
