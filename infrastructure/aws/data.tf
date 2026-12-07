# ---------------------------------------------------------------- PostgreSQL
resource "random_password" "db" {
  length  = 32
  special = false
}

resource "aws_db_subnet_group" "main" {
  name       = local.name
  subnet_ids = aws_subnet.private[*].id
}

resource "aws_db_parameter_group" "pg16" {
  name   = "${local.name}-pg16"
  family = "postgres16"
  parameter {
    name  = "log_min_duration_statement"
    value = "500" # log queries slower than half a second
  }
  parameter {
    name  = "rds.force_ssl"
    value = "1"
  }
}

resource "aws_db_instance" "main" {
  identifier                   = local.name
  engine                       = "postgres"
  engine_version               = "16"
  instance_class               = var.db_instance_class
  allocated_storage            = 50
  max_allocated_storage        = 500
  storage_type                 = "gp3"
  storage_encrypted            = true
  db_name                      = "food_bakery_erp"
  username                     = "erp"
  password                     = random_password.db.result
  db_subnet_group_name         = aws_db_subnet_group.main.name
  vpc_security_group_ids       = [aws_security_group.data.id]
  parameter_group_name         = aws_db_parameter_group.pg16.name
  multi_az                     = var.db_multi_az
  backup_retention_period      = var.db_backup_retention_days # daily snapshots + point-in-time recovery
  backup_window                = "20:30-21:30"                # 02:00-03:00 IST
  maintenance_window           = "sun:21:30-sun:22:30"        # Monday 03:00-04:00 IST
  copy_tags_to_snapshot        = true
  deletion_protection          = var.environment == "production"
  skip_final_snapshot          = var.environment != "production"
  final_snapshot_identifier    = "${local.name}-final"
  performance_insights_enabled = true
  auto_minor_version_upgrade   = true
  apply_immediately            = false
}

# ---------------------------------------------------------------- Redis
resource "aws_elasticache_subnet_group" "main" {
  name       = local.name
  subnet_ids = aws_subnet.private[*].id
}

resource "random_password" "redis" {
  length  = 32
  special = false
}

resource "aws_elasticache_replication_group" "main" {
  replication_group_id       = local.name
  description                = "ERP cache, rate limits and sessions"
  engine                     = "redis"
  engine_version             = "7.1"
  node_type                  = var.redis_node_type
  num_cache_clusters         = var.environment == "production" ? 2 : 1
  automatic_failover_enabled = var.environment == "production"
  subnet_group_name          = aws_elasticache_subnet_group.main.name
  security_group_ids         = [aws_security_group.data.id]
  at_rest_encryption_enabled = true
  transit_encryption_enabled = true
  auth_token                 = random_password.redis.result
  port                       = 6379
}

# ---------------------------------------------------------------- secrets
resource "random_password" "jwt" {
  length  = 64
  special = false
}

resource "random_password" "otp" {
  length  = 64
  special = false
}

# One secret holds every API setting that must stay private. Terraform fills the generated ones;
# the business keys are filled in by hand in the AWS console (see infrastructure/aws/README.md).
# Later edits in the console are kept: Terraform never overwrites this secret after creating it.
resource "aws_secretsmanager_secret" "api" {
  name                    = "erp/${var.environment}/api"
  recovery_window_in_days = 7
}

resource "aws_secretsmanager_secret_version" "api" {
  secret_id = aws_secretsmanager_secret.api.id
  secret_string = jsonencode({
    DATABASE_URL                  = "postgresql://erp:${random_password.db.result}@${aws_db_instance.main.address}:5432/food_bakery_erp?schema=public&sslmode=require"
    REDIS_URL                     = "rediss://:${random_password.redis.result}@${aws_elasticache_replication_group.main.primary_endpoint_address}:6379"
    JWT_ACCESS_SECRET             = random_password.jwt.result
    OTP_HASH_SECRET               = random_password.otp.result
    MSG91_AUTH_KEY                = ""
    MSG91_TEMPLATE_ID             = ""
    MSG91_SENDER                  = ""
    SMTP_URL                      = ""
    RAZORPAY_KEY_ID               = ""
    RAZORPAY_KEY_SECRET           = ""
    RAZORPAY_WEBHOOK_SECRET       = ""
    CLOUDINARY_URL                = ""
    GOOGLE_MAPS_SERVER_KEY        = ""
    FIREBASE_SERVICE_ACCOUNT_JSON = ""
    WHATSAPP_PHONE_NUMBER_ID      = ""
    WHATSAPP_ACCESS_TOKEN         = ""
    GOOGLE_OAUTH_CLIENT_IDS       = ""
  })
  lifecycle {
    ignore_changes = [secret_string]
  }
}
