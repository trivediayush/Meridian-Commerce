terraform {
  required_version = ">= 1.9.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.80"
    }
  }

  # Production remote state backend with encryption + DynamoDB locking
  backend "s3" {
    bucket         = "meridian-terraform-state-prod"
    key            = "platform/terraform.tfstate"
    region         = "us-east-1"
    encrypt        = true
    dynamodb_table = "meridian-terraform-locks"
  }
}

provider "aws" {
  region = var.aws_region
  default_tags {
    tags = {
      Project     = "meridian-commerce"
      Environment = var.environment
      ManagedBy   = "terraform"
    }
  }
}

variable "aws_region" {
  type    = string
  default = "us-east-1"
}

variable "environment" {
  type    = string
  default = "prod"
}

variable "vpc_cidr" {
  type    = string
  default = "10.40.0.0/16"
}

variable "acm_certificate_arn" {
  type        = string
  description = "ACM TLS certificate ARN for HTTPS ALB listener"
}

# ============================================================================
# 1. MULTI-AZ VPC (Public ALB Subnets + Private K8s/ECS & Stateful DB Subnets)
# ============================================================================
module "vpc" {
  source  = "terraform-aws-modules/vpc/aws"
  version = "~> 5.16"

  name = "meridian-${var.environment}-vpc"
  cidr = var.vpc_cidr

  azs             = ["${var.aws_region}a", "${var.aws_region}b", "${var.aws_region}c"]
  public_subnets  = ["10.40.1.0/24", "10.40.2.0/24", "10.40.3.0/24"]
  private_subnets = ["10.40.11.0/24", "10.40.12.0/24", "10.40.13.0/24"]

  public_subnet_tags = {
    "kubernetes.io/role/elb" = 1
  }
  private_subnet_tags = {
    "kubernetes.io/role/internal-elb" = 1
  }

  enable_nat_gateway                   = true
  single_nat_gateway                   = var.environment != "prod"
  one_nat_gateway_per_az               = var.environment == "prod"
  enable_dns_hostnames                 = true
  enable_dns_support                   = true
  enable_flow_log                      = true
  create_flow_log_cloudwatch_iam_role  = true
  create_flow_log_cloudwatch_log_group = true
}

# ============================================================================
# 2. LEAST-PRIVILEGE SECURITY GROUP CHAIN (Internet -> ALB -> K8s/ECS Nodes)
# ============================================================================
resource "aws_security_group" "alb" {
  name        = "meridian-${var.environment}-alb-sg"
  description = "Public HTTPS ingress only for Application Load Balancer"
  vpc_id      = module.vpc.vpc_id

  ingress {
    description = "HTTPS from Internet"
    from_port   = 443
    to_port     = 443
    protocol    = "tcp"
    cidr_blocks = ["0.0.0.0/0"]
  }

  egress {
    description = "Outbound to private app targets"
    from_port   = 8080
    to_port     = 8084
    protocol    = "tcp"
    cidr_blocks = [var.vpc_cidr]
  }
}

resource "aws_security_group" "workloads" {
  name        = "meridian-${var.environment}-workloads-sg"
  description = "Private Kubernetes & ECS workloads (microservices + in-cluster PostgreSQL 5432)"
  vpc_id      = module.vpc.vpc_id

  ingress {
    description     = "Traffic from ALB"
    from_port       = 8080
    to_port         = 8084
    protocol        = "tcp"
    security_groups = [aws_security_group.alb.id]
  }

  ingress {
    description = "Intra-cluster microservice mesh & K8s PostgreSQL (5432)"
    from_port   = 5432
    to_port     = 8084
    protocol    = "tcp"
    self        = true
  }

  egress {
    description = "Outbound HTTPS (ECR, S3 WAL backups, OIDC)"
    from_port   = 0
    to_port     = 0
    protocol    = "-1"
    cidr_blocks = ["0.0.0.0/0"]
  }
}
