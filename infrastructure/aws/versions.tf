terraform {
  required_version = ">= 1.6"
  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.0"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.6"
    }
  }
  # State lives in S3 with locking. Create the bucket once by hand (see README.md), then:
  #   terraform init -backend-config="bucket=<your-state-bucket>" -backend-config="key=erp/<env>.tfstate"
  backend "s3" {
    region       = "ap-south-1"
    use_lockfile = true
    encrypt      = true
  }
}

provider "aws" {
  region = var.region
  default_tags {
    tags = { Project = "food-bakery-erp", Environment = var.environment, ManagedBy = "terraform" }
  }
}

# CloudFront certificates must live in us-east-1. Only the ALB certificate is used here, so this
# alias is kept for a future CDN in front of the website.
provider "aws" {
  alias  = "us_east_1"
  region = "us-east-1"
}
