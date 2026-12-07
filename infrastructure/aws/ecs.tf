resource "aws_ecs_cluster" "main" {
  name = local.name
  setting {
    name  = "containerInsights"
    value = "enabled"
  }
}

resource "aws_cloudwatch_log_group" "app" {
  for_each          = toset(["api", "customer", "admin", "migrate"])
  name              = "/erp/${var.environment}/${each.key}"
  retention_in_days = var.environment == "production" ? 90 : 14
}

# Web containers reach the API at api.erp.local:4000 inside the network.
resource "aws_service_discovery_private_dns_namespace" "main" {
  name = "erp.local"
  vpc  = aws_vpc.main.id
}

resource "aws_service_discovery_service" "api" {
  name = "api"
  dns_config {
    namespace_id   = aws_service_discovery_private_dns_namespace.main.id
    routing_policy = "MULTIVALUE"
    dns_records {
      type = "A"
      ttl  = 10
    }
  }
  health_check_custom_config {}
}

# ---------------------------------------------------------------- IAM
data "aws_iam_policy_document" "ecs_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

# Used by ECS to pull images, write logs and read the API secret. The app itself gets no AWS rights.
resource "aws_iam_role" "execution" {
  name               = "${local.name}-ecs-execution"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}

resource "aws_iam_role_policy_attachment" "execution" {
  role       = aws_iam_role.execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

resource "aws_iam_role_policy" "execution_secret" {
  role = aws_iam_role.execution.id
  policy = jsonencode({
    Version   = "2012-10-17"
    Statement = [{ Effect = "Allow", Action = ["secretsmanager:GetSecretValue"], Resource = aws_secretsmanager_secret.api.arn }]
  })
}

resource "aws_iam_role" "task" {
  name               = "${local.name}-ecs-task"
  assume_role_policy = data.aws_iam_policy_document.ecs_assume.json
}

# ---------------------------------------------------------------- task definitions
locals {
  secret_keys = [
    "DATABASE_URL", "REDIS_URL", "JWT_ACCESS_SECRET", "OTP_HASH_SECRET",
    "MSG91_AUTH_KEY", "MSG91_TEMPLATE_ID", "MSG91_SENDER", "SMTP_URL",
    "RAZORPAY_KEY_ID", "RAZORPAY_KEY_SECRET", "RAZORPAY_WEBHOOK_SECRET", "CLOUDINARY_URL",
    "GOOGLE_MAPS_SERVER_KEY", "FIREBASE_SERVICE_ACCOUNT_JSON", "WHATSAPP_PHONE_NUMBER_ID", "WHATSAPP_ACCESS_TOKEN",
    "GOOGLE_OAUTH_CLIENT_IDS",
  ]
  api_secrets = [for k in local.secret_keys : { name = k, valueFrom = "${aws_secretsmanager_secret.api.arn}:${k}::" }]
  api_env = [
    { name = "NODE_ENV", value = "production" },
    { name = "PORT", value = "4000" },
    { name = "LOG_LEVEL", value = "info" },
    { name = "TRUST_PROXY", value = "true" },
    { name = "CORS_ORIGINS", value = "https://${var.domain},https://admin.${var.domain}" },
    { name = "PASSWORD_RESET_URL", value = "https://${var.domain}/reset-password" },
    { name = "SMS_PROVIDER", value = "msg91" },
    { name = "MAIL_PROVIDER", value = "smtp" },
    { name = "MAIL_FROM", value = "Orders <orders@${var.domain}>" },
    { name = "MEDIA_FOLDER_PREFIX", value = "erp-${var.environment}" },
  ]
  registry = { for k, r in aws_ecr_repository.app : k => r.repository_url }
  log = { for k, g in aws_cloudwatch_log_group.app : k => {
    logDriver = "awslogs"
    options   = { "awslogs-group" = g.name, "awslogs-region" = var.region, "awslogs-stream-prefix" = k }
  } }
}

resource "aws_ecs_task_definition" "api" {
  family                   = "${local.name}-api"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 1024
  memory                   = 2048
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn
  runtime_platform {
    cpu_architecture        = "X86_64"
    operating_system_family = "LINUX"
  }
  container_definitions = jsonencode([{
    name             = "api"
    image            = "${local.registry["api"]}:${var.image_tag}"
    essential        = true
    portMappings     = [{ containerPort = 4000 }]
    environment      = concat(local.api_env, [{ name = "JOBS_ENABLED", value = "true" }])
    secrets          = local.api_secrets
    logConfiguration = local.log["api"]
    stopTimeout      = 30
  }])
}

# Runs `prisma migrate deploy` once per release, before the new API version starts.
resource "aws_ecs_task_definition" "migrate" {
  family                   = "${local.name}-migrate"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 512
  memory                   = 1024
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn
  container_definitions = jsonencode([{
    name             = "migrate"
    image            = "${local.registry["api"]}:migrate-${var.image_tag}"
    essential        = true
    secrets          = [{ name = "DATABASE_URL", valueFrom = "${aws_secretsmanager_secret.api.arn}:DATABASE_URL::" }]
    logConfiguration = local.log["migrate"]
  }])
}

resource "aws_ecs_task_definition" "web" {
  for_each                 = toset(["customer", "admin"])
  family                   = "${local.name}-${each.key}"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = 512
  memory                   = 1024
  execution_role_arn       = aws_iam_role.execution.arn
  task_role_arn            = aws_iam_role.task.arn
  container_definitions = jsonencode([{
    name             = each.key
    image            = "${local.registry["web-${each.key}"]}:${var.image_tag}"
    essential        = true
    portMappings     = [{ containerPort = 3000 }]
    environment      = [{ name = "PORT", value = "3000" }, { name = "API_ORIGIN", value = "http://api.erp.local:4000" }]
    logConfiguration = local.log[each.key]
  }])
}

# ---------------------------------------------------------------- services
resource "aws_ecs_service" "api" {
  name                               = "api"
  cluster                            = aws_ecs_cluster.main.id
  task_definition                    = aws_ecs_task_definition.api.arn
  desired_count                      = var.api_count
  launch_type                        = "FARGATE"
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  health_check_grace_period_seconds  = 60
  enable_execute_command             = false
  deployment_circuit_breaker {
    enable   = true
    rollback = true # a release that fails its health checks rolls back by itself
  }
  network_configuration {
    subnets         = aws_subnet.private[*].id
    security_groups = [aws_security_group.app.id]
  }
  load_balancer {
    target_group_arn = aws_lb_target_group.app["api"].arn
    container_name   = "api"
    container_port   = 4000
  }
  service_registries {
    registry_arn = aws_service_discovery_service.api.arn
  }
  lifecycle {
    ignore_changes = [task_definition] # the deploy workflow rolls new versions
  }
  depends_on = [aws_lb_listener.https]
}

resource "aws_ecs_service" "web" {
  for_each                           = toset(["customer", "admin"])
  name                               = each.key
  cluster                            = aws_ecs_cluster.main.id
  task_definition                    = aws_ecs_task_definition.web[each.key].arn
  desired_count                      = var.environment == "production" ? 2 : 1
  launch_type                        = "FARGATE"
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  health_check_grace_period_seconds  = 30
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  network_configuration {
    subnets         = aws_subnet.private[*].id
    security_groups = [aws_security_group.app.id]
  }
  load_balancer {
    target_group_arn = aws_lb_target_group.app[each.key].arn
    container_name   = each.key
    container_port   = 3000
  }
  lifecycle {
    ignore_changes = [task_definition]
  }
  depends_on = [aws_lb_listener.https]
}

# Scale the API on CPU between var.api_count and three times that.
resource "aws_appautoscaling_target" "api" {
  service_namespace  = "ecs"
  resource_id        = "service/${aws_ecs_cluster.main.name}/${aws_ecs_service.api.name}"
  scalable_dimension = "ecs:service:DesiredCount"
  min_capacity       = var.api_count
  max_capacity       = var.api_count * 3
}

resource "aws_appautoscaling_policy" "api_cpu" {
  name               = "${local.name}-api-cpu"
  service_namespace  = "ecs"
  resource_id        = aws_appautoscaling_target.api.resource_id
  scalable_dimension = aws_appautoscaling_target.api.scalable_dimension
  policy_type        = "TargetTrackingScaling"
  target_tracking_scaling_policy_configuration {
    target_value = 60
    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
  }
}
