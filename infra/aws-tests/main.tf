terraform {
  required_version = "~> 1.17"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.75"
    }
  }
}

provider "aws" {
  region  = "us-east-1"
  profile = "lovekeep-admin"

  default_tags {
    tags = {
      project = "lovekeep"
      purpose = "tests"
    }
  }
}

data "aws_caller_identity" "current" {}

locals {
  account_id    = data.aws_caller_identity.current.account_id
  summary_model = "deepseek.v3.2"
}
