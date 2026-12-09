# ============================================================================
# 3. KMS ENCRYPTION + S3 BUCKET FOR KUBERNETES POSTGRESQL WAL & PITR BACKUPS
# ============================================================================
resource "aws_kms_key" "meridian" {
  description             = "CMK for K8s gp3 EBS PVCs, PostgreSQL WAL S3 backups, and CloudWatch Logs"
  deletion_window_in_days = 30
  enable_key_rotation     = true
}

resource "aws_s3_bucket" "pg_backups" {
  bucket = "meridian-${var.environment}-pg-backups"
}

resource "aws_s3_bucket_public_access_block" "pg_backups" {
  bucket                  = aws_s3_bucket.pg_backups.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_versioning" "pg_backups" {
  bucket = aws_s3_bucket.pg_backups.id
  versioning_configuration {
    status = "Enabled"
  }
}

resource "aws_s3_bucket_server_side_encryption_configuration" "pg_backups" {
  bucket = aws_s3_bucket.pg_backups.id
  rule {
    apply_server_side_encryption_by_default {
      kms_master_key_id = aws_kms_key.meridian.arn
      sse_algorithm     = "aws:kms"
    }
    bucket_key_enabled = true
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "pg_backups" {
  bucket = aws_s3_bucket.pg_backups.id
  rule {
    id     = "expire-old-wal-backups"
    status = "Enabled"
    expiration {
      days = 30
    }
  }
}

# ============================================================================
# 4. APPLICATION LOAD BALANCER (TLS 1.3 + PATH-BASED ROUTING TO NGINX/ECS/EKS)
# ============================================================================
resource "aws_lb" "public" {
  name                       = "meridian-${var.environment}-alb"
  internal                   = false
  load_balancer_type         = "application"
  security_groups            = [aws_security_group.alb.id]
  subnets                    = module.vpc.public_subnets
  drop_invalid_header_fields = true
  enable_deletion_protection = var.environment == "prod"
}

resource "aws_lb_target_group" "nginx_gateway" {
  name        = "meridian-${var.environment}-gateway-tg"
  port        = 8080
  protocol    = "HTTP"
  vpc_id      = module.vpc.vpc_id
  target_type = "ip"

  health_check {
    path                = "/health"
    interval            = 15
    timeout             = 5
    healthy_threshold   = 2
    unhealthy_threshold = 3
    matcher             = "200"
  }

  deregistration_delay = 30
}

resource "aws_lb_listener" "https" {
  load_balancer_arn = aws_lb.public.arn
  port              = 443
  protocol          = "HTTPS"
  ssl_policy        = "ELBSecurityPolicy-TLS13-1-2-2021-06"
  certificate_arn   = var.acm_certificate_arn

  default_action {
    type             = "forward"
    target_group_arn = aws_lb_target_group.nginx_gateway.arn
  }
}

# ============================================================================
# 5. AWS ECS FARGATE CLUSTER + CLOUD MAP INTERNAL SERVICE DISCOVERY
# ============================================================================
resource "aws_ecs_cluster" "main" {
  name = "meridian-${var.environment}-cluster"

  setting {
    name  = "containerInsights"
    value = "enabled"
  }
}

resource "aws_service_discovery_private_dns_namespace" "internal" {
  name        = "meridian.local"
  description = "Private DNS namespace for intra-VPC microservice discovery"
  vpc         = module.vpc.vpc_id
}

output "alb_dns_name" {
  value = aws_lb.public.dns_name
}

output "pg_backup_bucket" {
  value = aws_s3_bucket.pg_backups.bucket
}

output "ebs_kms_key_arn" {
  value = aws_kms_key.meridian.arn
}
