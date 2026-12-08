# Alarms go to an email list (add SMS or Slack to the SNS topic later if wanted).
resource "aws_sns_topic" "alerts" {
  name = "${local.name}-alerts"
}

resource "aws_sns_topic_subscription" "email" {
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email # AWS sends a confirmation email first
}

locals {
  alarm_actions = [aws_sns_topic.alerts.arn]
  lb_dim        = { LoadBalancer = aws_lb.main.arn_suffix }
}

# The website, admin or API has no healthy container.
resource "aws_cloudwatch_metric_alarm" "unhealthy" {
  for_each            = aws_lb_target_group.app
  alarm_name          = "${local.name}-${each.key}-down"
  alarm_description   = "No healthy ${each.key} containers behind the load balancer."
  namespace           = "AWS/ApplicationELB"
  metric_name         = "HealthyHostCount"
  dimensions          = merge(local.lb_dim, { TargetGroup = each.value.arn_suffix })
  statistic           = "Minimum"
  period              = 60
  evaluation_periods  = 2
  comparison_operator = "LessThanThreshold"
  threshold           = 1
  treat_missing_data  = "breaching"
  alarm_actions       = local.alarm_actions
  ok_actions          = local.alarm_actions
}

# More than 2% of API requests failing with a server error over 5 minutes.
resource "aws_cloudwatch_metric_alarm" "api_5xx" {
  alarm_name          = "${local.name}-api-errors"
  alarm_description   = "Over 2% of API requests are failing (5xx). Check /erp/${var.environment}/api logs."
  comparison_operator = "GreaterThanThreshold"
  threshold           = 2
  evaluation_periods  = 5
  datapoints_to_alarm = 3
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_actions
  metric_query {
    id          = "rate"
    expression  = "100 * errors / MAX([errors, requests])"
    label       = "5xx %"
    return_data = true
  }
  metric_query {
    id = "errors"
    metric {
      namespace   = "AWS/ApplicationELB"
      metric_name = "HTTPCode_Target_5XX_Count"
      dimensions  = merge(local.lb_dim, { TargetGroup = aws_lb_target_group.app["api"].arn_suffix })
      period      = 60
      stat        = "Sum"
    }
  }
  metric_query {
    id = "requests"
    metric {
      namespace   = "AWS/ApplicationELB"
      metric_name = "RequestCount"
      dimensions  = merge(local.lb_dim, { TargetGroup = aws_lb_target_group.app["api"].arn_suffix })
      period      = 60
      stat        = "Sum"
    }
  }
}

# Slow API: 95th percentile over 2 seconds for 10 minutes.
resource "aws_cloudwatch_metric_alarm" "api_slow" {
  alarm_name          = "${local.name}-api-slow"
  alarm_description   = "API responses are slow (p95 over 2 s)."
  namespace           = "AWS/ApplicationELB"
  metric_name         = "TargetResponseTime"
  dimensions          = merge(local.lb_dim, { TargetGroup = aws_lb_target_group.app["api"].arn_suffix })
  extended_statistic  = "p95"
  period              = 300
  evaluation_periods  = 2
  comparison_operator = "GreaterThanThreshold"
  threshold           = 2
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_actions
}

resource "aws_cloudwatch_metric_alarm" "db_cpu" {
  alarm_name          = "${local.name}-db-cpu"
  alarm_description   = "Database CPU over 80% for 15 minutes."
  namespace           = "AWS/RDS"
  metric_name         = "CPUUtilization"
  dimensions          = { DBInstanceIdentifier = aws_db_instance.main.identifier }
  statistic           = "Average"
  period              = 300
  evaluation_periods  = 3
  comparison_operator = "GreaterThanThreshold"
  threshold           = 80
  alarm_actions       = local.alarm_actions
}

resource "aws_cloudwatch_metric_alarm" "db_storage" {
  alarm_name          = "${local.name}-db-storage"
  alarm_description   = "Less than 5 GB of database storage left (it grows by itself up to 500 GB)."
  namespace           = "AWS/RDS"
  metric_name         = "FreeStorageSpace"
  dimensions          = { DBInstanceIdentifier = aws_db_instance.main.identifier }
  statistic           = "Minimum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "LessThanThreshold"
  threshold           = 5 * 1024 * 1024 * 1024
  alarm_actions       = local.alarm_actions
}

resource "aws_cloudwatch_metric_alarm" "redis_memory" {
  alarm_name          = "${local.name}-redis-memory"
  alarm_description   = "Redis memory over 80%."
  namespace           = "AWS/ElastiCache"
  metric_name         = "DatabaseMemoryUsagePercentage"
  dimensions          = { ReplicationGroupId = aws_elasticache_replication_group.main.id }
  statistic           = "Maximum"
  period              = 300
  evaluation_periods  = 2
  comparison_operator = "GreaterThanThreshold"
  threshold           = 80
  alarm_actions       = local.alarm_actions
}

# Application errors logged by the API (pino level 50 = error, 60 = fatal).
resource "aws_cloudwatch_log_metric_filter" "api_errors" {
  name           = "${local.name}-api-logged-errors"
  log_group_name = aws_cloudwatch_log_group.app["api"].name
  pattern        = "{ $.level >= 50 }"
  metric_transformation {
    name      = "ApiLoggedErrors"
    namespace = "ERP/${var.environment}"
    value     = "1"
  }
}

resource "aws_cloudwatch_metric_alarm" "api_logged_errors" {
  alarm_name          = "${local.name}-api-logged-errors"
  alarm_description   = "The API logged more than 20 errors in 5 minutes (payments, SMS, jobs)."
  namespace           = "ERP/${var.environment}"
  metric_name         = "ApiLoggedErrors"
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  comparison_operator = "GreaterThanThreshold"
  threshold           = 20
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_actions
}

# Outside-in check from AWS's network: the shop's home page and the API's readiness.
resource "aws_route53_health_check" "site" {
  for_each          = { customer = { host = var.domain, path = "/" }, api = { host = "api.${var.domain}", path = "/api/v1/health/ready" } }
  fqdn              = each.value.host
  port              = 443
  type              = "HTTPS"
  resource_path     = each.value.path
  failure_threshold = 3
  request_interval  = 30
  tags              = { Name = "${local.name}-${each.key}" }
}

resource "aws_cloudwatch_dashboard" "main" {
  dashboard_name = local.name
  dashboard_body = jsonencode({
    widgets = [
      { type = "metric", width = 12, height = 6, properties = { title = "Requests", region = var.region, stat = "Sum", period = 60, metrics = [["AWS/ApplicationELB", "RequestCount", "LoadBalancer", aws_lb.main.arn_suffix]] } },
      { type = "metric", width = 12, height = 6, properties = { title = "API p95 response time (s)", region = var.region, stat = "p95", period = 60, metrics = [["AWS/ApplicationELB", "TargetResponseTime", "LoadBalancer", aws_lb.main.arn_suffix, "TargetGroup", aws_lb_target_group.app["api"].arn_suffix]] } },
      { type = "metric", width = 12, height = 6, properties = { title = "5xx errors", region = var.region, stat = "Sum", period = 60, metrics = [["AWS/ApplicationELB", "HTTPCode_Target_5XX_Count", "LoadBalancer", aws_lb.main.arn_suffix]] } },
      { type = "metric", width = 12, height = 6, properties = { title = "Database CPU %", region = var.region, stat = "Average", period = 300, metrics = [["AWS/RDS", "CPUUtilization", "DBInstanceIdentifier", aws_db_instance.main.identifier]] } },
    ]
  })
}
