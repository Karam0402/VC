# AWS infrastructure (Mumbai, ap-south-1)

Terraform for everything the ERP runs on. Nothing here has been applied yet: it needs the business's AWS account.

```
Internet ── Route 53 ── WAF ── Load balancer (HTTPS, TLS 1.2+)
                               ├── <domain>         → website containers (2)
                               ├── admin.<domain>  → admin containers (2)
                               └── api.<domain>    → API containers (2–6, scale on CPU)
Private subnets: containers ── PostgreSQL 16 (Multi-AZ, encrypted, 14-day point-in-time recovery)
                            └─ Redis 7 (TLS, password, replica)
Secrets Manager (API keys) · ECR (images) · CloudWatch (logs, alarms, dashboard) · AWS Backup (weekly 1 yr, monthly 8 yrs)
```

| File | What |
|---|---|
| `network.tf` | VPC over two zones, public subnets for the load balancer, private subnets for everything else, one NAT gateway, security groups |
| `data.tf` | PostgreSQL, Redis, and the API secret (generated passwords and empty slots for business keys) |
| `ecr.tf` | Image registries (immutable tags, scan on push, keep last 30) |
| `alb.tf` | Certificate, load balancer, host rules, DNS records, web firewall (AWS managed rules + per-IP rate limit) |
| `ecs.tf` | Fargate cluster, task definitions, services with automatic rollback, API autoscaling, internal DNS `api.erp.local` |
| `monitoring.tf` | Email alarms (site down, API errors over 2%, slow API, database CPU and storage, Redis memory, logged errors), outside-in health checks, dashboard |
| `backup.tf` | AWS Backup plan with a locked vault |
| `github.tf` | Role GitHub Actions uses to deploy (OIDC, no stored keys) |

## Rough monthly cost (production, on-demand, before tax)

About **US$ 350–450** (₹30,000–38,000): Multi-AZ db.t4g.medium ~$140, 6 small Fargate tasks ~$120, NAT gateway ~$45, load balancer ~$25, Redis with replica ~$50, WAF, logs, backups and secrets ~$30. Staging with a single-zone database and one container each is about $150. Check the AWS pricing calculator before committing; reserved instances or savings plans cut 30–40% after the first few months.

## One-time setup

1. **AWS account** with billing alerts, MFA on the root user, and an admin IAM user for setup.
2. **Domain in Route 53.** Create a hosted zone for the domain and set the registrar's name servers to it.
3. **State bucket** (once per account): `aws s3api create-bucket --bucket <name>-erp-tfstate --region ap-south-1 --create-bucket-configuration LocationConstraint=ap-south-1`, then turn on versioning and block public access.
4. **Apply staging first:**
   ```bash
   cd infrastructure/aws
   terraform init -backend-config="bucket=<name>-erp-tfstate" -backend-config="key=erp/staging.tfstate"
   terraform apply -var environment=staging -var domain=staging.<domain> -var hosted_zone_id=<zone> \
     -var alert_email=<email> -var github_repository=Karam0402/VC -var db_multi_az=false -var api_count=1
   ```
   Production is the same with `key=erp/production.tfstate`, `environment=production` and `domain=<domain>`. Use a separate workspace directory or `-reconfigure` between them.
5. **Fill in the business keys** in Secrets Manager → `erp/<env>/api` (output `api_secret_name`): `MSG91_AUTH_KEY`, `MSG91_TEMPLATE_ID`, `SMTP_URL`, and when ready Razorpay, Cloudinary, Google Maps, Firebase and WhatsApp. The API refuses to start until MSG91 and SMTP are filled in, by design.
6. **GitHub:** Settings → Environments → create `staging` and `production`. On `production` add required reviewers. In each, add variables `AWS_DEPLOY_ROLE_ARN`, `PRIVATE_SUBNETS`, `APP_SECURITY_GROUP` (from `terraform output`), `DOMAIN`, `STORE_NAME` and `GOOGLE_CLIENT_ID`.
7. **First deploy:** merge to `main` (staging deploys itself), or run the Deploy workflow by hand. Then seed the first owner once with the seed task (see `docs/runbooks/RUNBOOKS.md`, "First owner account").
8. Confirm the SNS email subscription AWS sends to `alert_email`.

## Why these choices

- **Mumbai region** keeps customer and GST data in India (DPDP Act) and keeps latency low.
- **Fargate** means no servers to patch. The API is stateless (sessions in Redis, files in Cloudinary), so it scales by adding containers.
- **One NAT gateway** saves about $45 a month; if that zone fails, containers can't reach outside services (SMS, Razorpay) until it recovers. Add a second for full zone redundancy if needed.
- Terraform has been formatted but **not validated against AWS** from this environment, because the Terraform registry is blocked here. Run `terraform validate` and `terraform plan` on first use and expect small fixes.
