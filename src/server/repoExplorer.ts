import fs from 'node:fs';
import path from 'node:path';

export interface RepoBlueprintFile {
  path: string;
  category:
    | 'catalog-java'
    | 'inventory-python'
    | 'orders-node'
    | 'payments-go'
    | 'k8s-postgres'
    | 'nginx-docker'
    | 'terraform-aws'
    | 'kubernetes'
    | 'ecs-alb'
    | 'devsecops-cicd';
  language: string;
  sizeBytes: number;
  summary: string;
}

const CURATED_BLUEPRINTS: Array<{
  path: string;
  category: RepoBlueprintFile['category'];
  language: string;
  summary: string;
}> = [
  {
    path: 'services/catalog-java/src/main/java/com/meridian/catalog/CatalogApplication.java',
    category: 'catalog-java',
    language: 'java',
    summary: 'Spring Boot 3.4 REST API, JPA entity, and Bean Validation for Product Catalog',
  },
  {
    path: 'services/catalog-java/pom.xml',
    category: 'catalog-java',
    language: 'xml',
    summary: 'Maven dependencies: Spring Web, JPA, PostgreSQL, Actuator, Prometheus',
  },
  {
    path: 'services/catalog-java/src/main/resources/application.yml',
    category: 'catalog-java',
    language: 'yaml',
    summary: 'HikariCP pool tuning, graceful shutdown, Actuator probes, TLS Postgres SSL mode',
  },
  {
    path: 'services/catalog-java/Dockerfile',
    category: 'catalog-java',
    language: 'dockerfile',
    summary: 'Multi-stage Maven -> Temurin 21 JRE Alpine non-root hardened container',
  },
  {
    path: 'services/inventory-python/app/main.py',
    category: 'inventory-python',
    language: 'python',
    summary: 'FastAPI + asyncpg atomic SELECT FOR UPDATE stock reservation & Prometheus metrics',
  },
  {
    path: 'services/inventory-python/requirements.txt',
    category: 'inventory-python',
    language: 'text',
    summary: 'Pinned Python 3.12 production dependencies for FastAPI and asyncpg',
  },
  {
    path: 'services/inventory-python/Dockerfile',
    category: 'inventory-python',
    language: 'dockerfile',
    summary: 'Multi-stage wheel builder -> minimal Python 3.12-slim non-root container',
  },
  {
    path: 'services/orders-node/src/index.ts',
    category: 'orders-node',
    language: 'typescript',
    summary: 'Distributed Saga Orchestrator calling Catalog, Inventory & Payments with rollback',
  },
  {
    path: 'services/orders-node/package.json',
    category: 'orders-node',
    language: 'json',
    summary: 'Node.js 22 Express, pg, and Zod manifest for Orders Orchestrator',
  },
  {
    path: 'services/orders-node/Dockerfile',
    category: 'orders-node',
    language: 'dockerfile',
    summary: 'Multi-stage TypeScript build -> non-root Node 22 Alpine with tini PID 1',
  },
  {
    path: 'services/payments-go/main.go',
    category: 'payments-go',
    language: 'go',
    summary: 'Go 1.23 idempotent double-entry payment ledger with pgx/v5 & HMAC verification',
  },
  {
    path: 'services/payments-go/go.mod',
    category: 'payments-go',
    language: 'go',
    summary: 'Go module manifest pinned to Go 1.23 and pgx/v5',
  },
  {
    path: 'services/payments-go/Dockerfile',
    category: 'payments-go',
    language: 'dockerfile',
    summary: 'Static CGO_ENABLED=0 binary in Google Distroless nonroot (~12MB image)',
  },
  {
    path: 'infra/k8s/postgres-cnpg-cluster.yaml',
    category: 'k8s-postgres',
    language: 'yaml',
    summary: 'CloudNativePG 3-node HA Postgres 16 cluster, PgBouncer pooler & S3 WAL PITR backups',
  },
  {
    path: 'infra/k8s/postgres-statefulset.yaml',
    category: 'k8s-postgres',
    language: 'yaml',
    summary: 'Hardened K8s Postgres 16 StatefulSet, encrypted gp3 StorageClass & Backup CronJob',
  },
  {
    path: 'db/migrations/001_init_schemas.sql',
    category: 'k8s-postgres',
    language: 'sql',
    summary: 'PostgreSQL 16 isolated schemas (catalog, inventory, orders, payments) + constraints',
  },
  {
    path: 'db/scripts/k8s-pg-backup-restore.sh',
    category: 'k8s-postgres',
    language: 'bash',
    summary: 'Kubernetes PostgreSQL backup, SHA-256 verification, and disaster-recovery restore drill',
  },
  {
    path: 'infra/nginx/nginx.conf',
    category: 'nginx-docker',
    language: 'nginx',
    summary: 'Unprivileged Nginx API Gateway with rate limiting, HSTS/CSP, and ALB /health probe',
  },
  {
    path: 'docker-compose.yml',
    category: 'nginx-docker',
    language: 'yaml',
    summary: 'Local production-parity polyglot stack with isolated backend network & Postgres 16',
  },
  {
    path: 'infra/terraform/main.tf',
    category: 'terraform-aws',
    language: 'hcl',
    summary: 'S3+DynamoDB remote state, Multi-AZ VPC with K8s subnet tags, least-privilege SGs',
  },
  {
    path: 'infra/terraform/alb_ecs_storage.tf',
    category: 'terraform-aws',
    language: 'hcl',
    summary: 'KMS CMK + S3 Postgres WAL backup bucket, HTTPS TLS 1.3 ALB, ECS & Cloud Map DNS',
  },
  {
    path: 'infra/k8s/deployments.yaml',
    category: 'kubernetes',
    language: 'yaml',
    summary: 'Restricted Pod Security namespace + hardened Deployments wired to K8s PostgreSQL',
  },
  {
    path: 'infra/k8s/security-and-ingress.yaml',
    category: 'kubernetes',
    language: 'yaml',
    summary: 'Zero-trust default-deny & Postgres 5432 NetworkPolicies, HPA, PDB, AWS ALB Ingress',
  },
  {
    path: 'infra/ecs/task-definitions.json',
    category: 'ecs-alb',
    language: 'json',
    summary: 'ECS Fargate ARM64 task definition with Secrets Manager injection & Cloud Map DNS',
  },
  {
    path: '.github/workflows/devsecops.yml',
    category: 'devsecops-cicd',
    language: 'yaml',
    summary: 'Gitleaks -> Semgrep -> Checkov -> Syft SBOM -> Trivy -> Cosign -> ECS -> OWASP ZAP',
  },
];

const ALLOWLISTED_PATHS = new Set(CURATED_BLUEPRINTS.map((entry) => entry.path));

export function isAllowedRepoPath(relativePath: string): boolean {
  const normalized = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (normalized.includes('..')) return false;
  return ALLOWLISTED_PATHS.has(normalized);
}

export function resolveSafeRepoPath(repoRoot: string, relativePath: string): string {
  const normalized = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!isAllowedRepoPath(normalized)) {
    throw new Error('Requested path is not in the blueprint allowlist');
  }
  const rootAbs = path.resolve(repoRoot);
  const targetAbs = path.resolve(rootAbs, normalized);
  if (!targetAbs.startsWith(rootAbs + path.sep)) {
    throw new Error('Path traversal attempt blocked');
  }
  return targetAbs;
}

export function listRepoBlueprints(repoRoot: string): RepoBlueprintFile[] {
  const result: RepoBlueprintFile[] = [];
  for (const item of CURATED_BLUEPRINTS) {
    const abs = resolveSafeRepoPath(repoRoot, item.path);
    if (fs.existsSync(abs)) {
      const stat = fs.statSync(abs);
      result.push({
        ...item,
        sizeBytes: stat.size,
      });
    }
  }
  return result;
}

export function readRepoBlueprint(repoRoot: string, relativePath: string): {
  meta: RepoBlueprintFile;
  content: string;
} {
  const normalized = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  const abs = resolveSafeRepoPath(repoRoot, normalized);
  const entry = CURATED_BLUEPRINTS.find((item) => item.path === normalized);
  if (!entry || !fs.existsSync(abs)) {
    throw new Error('Blueprint file not found');
  }
  const content = fs.readFileSync(abs, 'utf8');
  return {
    meta: { ...entry, sizeBytes: Buffer.byteLength(content, 'utf8') },
    content,
  };
}
