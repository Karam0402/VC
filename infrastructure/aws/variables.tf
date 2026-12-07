variable "environment" {
  description = "staging or production"
  type        = string
  validation {
    condition     = contains(["staging", "production"], var.environment)
    error_message = "environment must be staging or production"
  }
}

variable "region" {
  description = "AWS region. Mumbai keeps customer data in India and latency low."
  type        = string
  default     = "ap-south-1"
}

variable "domain" {
  description = "The shop's domain, e.g. yourbakery.in. The website is served on it, admin on admin.<domain>, API on api.<domain>."
  type        = string
}

variable "hosted_zone_id" {
  description = "Route 53 hosted zone for the domain (create it and point the registrar's name servers at it first)."
  type        = string
}

variable "alert_email" {
  description = "Who gets alarm emails (site down, errors, database full)."
  type        = string
}

variable "image_tag" {
  description = "Image tag to run (the git commit SHA, set by the deploy workflow)."
  type        = string
  default     = "latest"
}

variable "api_count" {
  description = "Number of API containers. Two or more for no downtime during deploys."
  type        = number
  default     = 2
}

variable "db_instance_class" {
  type    = string
  default = "db.t4g.medium"
}

variable "db_multi_az" {
  description = "A standby database in a second zone. Recommended for production."
  type        = bool
  default     = true
}

variable "db_backup_retention_days" {
  description = "Point-in-time recovery window."
  type        = number
  default     = 14
}

variable "redis_node_type" {
  type    = string
  default = "cache.t4g.small"
}

variable "github_repository" {
  description = "owner/name of the GitHub repository allowed to deploy (OIDC, no stored AWS keys)."
  type        = string
}
