output "ecr_repositories" {
  value = { for k, r in aws_ecr_repository.app : k => r.repository_url }
}

output "deploy_role_arn" {
  description = "Put this in the GitHub environment variable AWS_DEPLOY_ROLE_ARN."
  value       = aws_iam_role.deploy.arn
}

output "cluster" {
  value = aws_ecs_cluster.main.name
}

output "private_subnets" {
  description = "For the deploy workflow's migration task (GitHub variable PRIVATE_SUBNETS, comma separated)."
  value       = join(",", aws_subnet.private[*].id)
}

output "app_security_group" {
  description = "GitHub variable APP_SECURITY_GROUP."
  value       = aws_security_group.app.id
}

output "api_secret_name" {
  description = "Fill in the business keys here (MSG91, SMTP, Razorpay, Cloudinary, Maps, Firebase, WhatsApp)."
  value       = aws_secretsmanager_secret.api.name
}

output "load_balancer_dns" {
  value = aws_lb.main.dns_name
}
