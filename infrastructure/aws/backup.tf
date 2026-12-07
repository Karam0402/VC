# RDS keeps daily snapshots and point-in-time recovery for var.db_backup_retention_days.
# On top of that, AWS Backup keeps weekly copies for a year in a separate, locked vault, so a
# mistake or a compromised account can't delete every copy.
resource "aws_backup_vault" "main" {
  name = "${local.name}-vault"
}

resource "aws_backup_vault_lock_configuration" "main" {
  count              = var.environment == "production" ? 1 : 0
  backup_vault_name  = aws_backup_vault.main.name
  min_retention_days = 7
  max_retention_days = 3000
}

resource "aws_backup_plan" "main" {
  name = "${local.name}-plan"
  rule {
    rule_name         = "weekly"
    target_vault_name = aws_backup_vault.main.name
    schedule          = "cron(30 21 ? * SAT *)" # Sunday 03:00 IST
    lifecycle {
      delete_after = 365
    }
  }
  rule {
    rule_name         = "monthly-financial-year"
    target_vault_name = aws_backup_vault.main.name
    schedule          = "cron(30 21 1 * ? *)"
    lifecycle {
      delete_after = 2920 # 8 years: GST records must be kept for 72 months after the year's annual return
    }
  }
}

data "aws_iam_policy_document" "backup_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["backup.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "backup" {
  name               = "${local.name}-backup"
  assume_role_policy = data.aws_iam_policy_document.backup_assume.json
}

resource "aws_iam_role_policy_attachment" "backup" {
  role       = aws_iam_role.backup.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSBackupServiceRolePolicyForBackup"
}

resource "aws_backup_selection" "db" {
  name         = "${local.name}-db"
  plan_id      = aws_backup_plan.main.id
  iam_role_arn = aws_iam_role.backup.arn
  resources    = [aws_db_instance.main.arn]
}
