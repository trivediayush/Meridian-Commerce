# Meridian Commerce — Production Polyglot Microservices & DevSecOps Guide

This repository contains a complete, production-structured polyglot microservices platform built for real-world hosting and DevSecOps practice across **Java 21**, **Python 3.12**, **Node.js 22**, **Go 1.23**, **Kubernetes-Native PostgreSQL 16 (CloudNativePG 3-Node HA & StatefulSet)**, **Nginx**, **Terraform**, **AWS ALB & ECS Fargate**, **Kubernetes (EKS)**, and **GitHub Actions DevSecOps**.

## Architecture Overview

```text
Internet -> AWS WAFv2 -> AWS ALB (HTTPS TLS 1.3) -> Unprivileged Nginx Gateway (:8080)
  ├── /api/catalog/*    -> catalog-java     (Java 21 / Spring Boot 3.4 :8081)
  ├── /api/inventory/*  -> inventory-python (Python 3.12 / FastAPI     :8082)
  ├── /api/orders/*     -> orders-node      (Node.js 22 / Express Saga :8083)
  └── /api/payments/*   -> payments-go      (Go 1.23 / Distroless      :8084)
                                │
                                ▼
       Kubernetes-Native PostgreSQL 16 (Encrypted gp3 PVCs · PgBouncer · S3 WAL Backups)
       Isolated Schemas: catalog | inventory | orders | payments
```

## Phase 1 — Local Production-Parity Stack (Docker Compose + Nginx + Postgres)

```bash
cp .env.example .env
# Set strong local values for POSTGRES_PASSWORD and PAYMENT_WEBHOOK_SECRET in .env
docker compose up --build -d
docker compose ps
curl -i http://localhost:8080/health
```

## Phase 2 — Production PostgreSQL 16 on Kubernetes (No RDS)

1. Load the 4-schema migration into Kubernetes as a ConfigMap and deploy either **CloudNativePG (3-node Multi-AZ HA + PgBouncer + S3 WAL PITR)** or the **Hardened Native StatefulSet**:

```bash
kubectl create namespace meridian-prod --dry-run=client -o yaml | kubectl apply -f -
kubectl -n meridian-prod create configmap meridian-pg-init-sql --from-file=db/migrations/001_init_schemas.sql

# Option A (Production Multi-AZ HA with automated failover & PgBouncer):
kubectl apply --server-side -f https://raw.githubusercontent.com/cloudnative-pg/cloudnative-pg/release-1.25/releases/cnpg-1.25.0.yaml
kubectl apply -f infra/k8s/postgres-cnpg-cluster.yaml

# Option B (Operator-free StatefulSet with encrypted gp3 StorageClass & Backup CronJob):
kubectl apply -f infra/k8s/postgres-statefulset.yaml
```

2. Run backup verification & disaster-recovery restore drills:

```bash
chmod +x db/scripts/k8s-pg-backup-restore.sh
./db/scripts/k8s-pg-backup-restore.sh backup
./db/scripts/k8s-pg-backup-restore.sh restore /tmp/meridian_k8s_<timestamp>.dump
```

## Phase 3 — DevSecOps Pipeline (`.github/workflows/devsecops.yml`)

- **Keyless AWS Auth**: GitHub OIDC (`id-token: write`) assuming `AWS_DEPLOY_ROLE_ARN` scoped strictly to `refs/heads/main`.
- **Shift-Left Gates**: `Gitleaks` (secrets) -> `Semgrep` (Java/Python/TS/Go SAST) -> `Checkov` (Terraform/K8s/Docker IaC).
- **Supply Chain Security**: Immutable Git SHA tags (`sha-<12>`), `Syft` CycloneDX SBOM, `Trivy` failing on `CRITICAL,HIGH`, and `Cosign` keyless digest signing.
- **Runtime Verification**: ECS Deployment Circuit Breaker auto-rollback + `OWASP ZAP` DAST scan against staging ALB.

## Phase 4 — Terraform AWS Production Infrastructure (`infra/terraform/`)

Provisions Multi-AZ VPC (with EKS ALB subnet tags), KMS CMK for EBS PVCs & S3 PostgreSQL WAL backups, HTTPS TLS 1.3 ALB, and ECS Cluster (no RDS):

```bash
cd infra/terraform
terraform fmt -check -recursive
terraform init
terraform validate
terraform plan -var="acm_certificate_arn=arn:aws:acm:us-east-1:<account>:certificate/<id>" -out=tfplan
terraform apply tfplan
```

## Phase 5 — AWS ECS Fargate + ALB + Cloud Map (`infra/ecs/`)

```bash
aws ecs register-task-definition --cli-input-json file://infra/ecs/task-definitions.json
aws ecs update-service \
  --cluster meridian-prod-cluster \
  --service orders-node \
  --task-definition meridian-orders-node-prod \
  --deployment-configuration "deploymentCircuitBreaker={enable=true,rollback=true},maximumPercent=200,minimumHealthyPercent=100"
```

## Phase 6 — Production Kubernetes / EKS Hardening (`infra/k8s/`)

```bash
kubectl apply -f infra/k8s/deployments.yaml
kubectl apply -f infra/k8s/security-and-ingress.yaml
kubectl -n meridian-prod get pods,pvc,networkpolicy,hpa,pdb,ingress
```
