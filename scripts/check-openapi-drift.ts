import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';

interface ImplementedRoute {
  method: string;
  routePath: string;
  normalized: string;
  filePath: string;
}

const HTTP_METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;

/**
 * Documented runtime platform, authentication, MFA, OIDC, media-serving, and read routes
 * that extend the canonical 89-operation OpenAPI v1.2-draft baseline without altering its
 * existing contracts. Any new route outside OpenAPI v1.2-draft MUST be registered here AND
 * covered in API_AUDIT_MATRIX.csv before CI passes.
 */
export const DOCUMENTED_EXTENSION_OPERATIONS: ReadonlyMap<
  string,
  { auth: string; capability: string; purpose: string }
> = new Map([
  [
    'GET /health',
    {
      auth: 'Public',
      capability: 'None',
      purpose: 'Container/orchestrator PostgreSQL + service health readiness probe.',
    },
  ],
  [
    'GET /openapi',
    {
      auth: 'Public',
      capability: 'None',
      purpose: 'Serves active OpenAPI v1.2-draft contract as JSON or YAML.',
    },
  ],
  [
    'POST /auth/register',
    {
      auth: 'Public (Rate-Limited)',
      capability: 'None',
      purpose: 'Student account registration with primary email creation and verification token.',
    },
  ],
  [
    'POST /auth/login',
    {
      auth: 'Public (Rate-Limited)',
      capability: 'None',
      purpose: 'Session authentication supporting scrypt password + TOTP/recovery MFA.',
    },
  ],
  [
    'GET /auth/oidc/login',
    {
      auth: 'Public (Rate-Limited)',
      capability: 'None',
      purpose: 'Initiates DIU OIDC Authorization Code + PKCE S256 redirect with sealed tx cookie.',
    },
  ],
  [
    'GET /auth/oidc/callback',
    {
      auth: 'Signed OIDC Tx Cookie',
      capability: 'One-time tx replay guard',
      purpose: 'Validates state, nonce, JWKS signature, aud/azp/exp/nbf, and links DIU identity.',
    },
  ],
  [
    'POST /auth/password-reset/request',
    {
      auth: 'Public (Rate-Limited)',
      capability: 'None',
      purpose: 'Dispatches outbox password-reset email for verified institutional emails.',
    },
  ],
  [
    'POST /auth/password-reset/confirm',
    {
      auth: 'One-Time Reset Token',
      capability: 'None',
      purpose: 'Completes password reset and revokes prior sessions.',
    },
  ],
  [
    'GET /me/mfa/totp',
    {
      auth: 'Authenticated Session',
      capability: 'Self account',
      purpose: 'Returns TOTP enrollment metadata and remaining recovery code count (never secret).',
    },
  ],
  [
    'POST /me/mfa/totp/enroll',
    {
      auth: 'Authenticated Session + CSRF',
      capability: 'Self account',
      purpose: 'Generates AES-256-GCM encrypted pending TOTP secret + otpauth URI.',
    },
  ],
  [
    'POST /me/mfa/totp/confirm',
    {
      auth: 'Authenticated Session + CSRF',
      capability: 'Self account',
      purpose: 'Verifies initial RFC 6238 code, enables MFA, and returns single-view recovery codes.',
    },
  ],
  [
    'POST /me/mfa/totp/disable',
    {
      auth: 'Authenticated Session + CSRF',
      capability: 'Step-up / valid TOTP or recovery',
      purpose: 'Disables TOTP MFA and cleans encrypted enrollment secret + recovery codes.',
    },
  ],
  [
    'GET /products',
    {
      auth: 'Public / Optional Session',
      capability: 'None',
      purpose: 'Convenience public catalog search endpoint complementing /discover.',
    },
  ],
  [
    'GET /shops/{param}/ownership-transfers',
    {
      auth: 'Authenticated Session',
      capability: 'Active shop member',
      purpose: 'Lists pending and historical provisional ownership transfers for a shop.',
    },
  ],
  [
    'PUT /media/quarantine-upload/{param}',
    {
      auth: 'HMAC Upload Capability Token',
      capability: 'Uploader + shop role check',
      purpose: 'Streaming size-capped upload sink to private quarantine bucket.',
    },
  ],
  [
    'GET /media/{param}/public',
    {
      auth: 'Public',
      capability: 'READY + CLEAN + PUBLISHED shop',
      purpose: 'Serves sanitized CARD/THUMBNAIL derivatives with ETag & short max-age.',
    },
  ],
  [
    'GET /admin/roles',
    {
      auth: 'Admin Session + MFA',
      capability: 'roles:read',
      purpose: 'Lists admin roles, permissions, and active role assignments.',
    },
  ],
  [
    'POST /admin/accounts/{param}/mfa/reset',
    {
      auth: 'Admin Session + MFA + Step-Up + CSRF',
      capability: 'ops:jobs',
      purpose: 'Resets target account MFA factors with mandatory reason and immutable audit entry.',
    },
  ],
]);

export function normalizeOperationKey(method: string, routePath: string): string {
  return `${method.toUpperCase()} ${routePath.replace(/\{[^}]+\}/g, '{param}')}`;
}

export function loadOpenApiOperations(specPath: string): Map<string, { method: string; path: string }> {
  const spec = yaml.load(fs.readFileSync(specPath, 'utf8')) as {
    paths?: Record<string, Record<string, unknown>>;
  };
  const ops = new Map<string, { method: string; path: string }>();
  for (const [p, methods] of Object.entries(spec.paths ?? {})) {
    for (const m of Object.keys(methods)) {
      if ((HTTP_METHODS as readonly string[]).includes(m.toUpperCase())) {
        ops.set(normalizeOperationKey(m, p), { method: m.toUpperCase(), path: p });
      }
    }
  }
  return ops;
}

export function scanImplementedApiRoutes(apiRootDir: string): ImplementedRoute[] {
  const results: ImplementedRoute[] = [];
  const walk = (dir: string, prefix = ''): void => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, `${prefix}/${entry.name}`);
      } else if (entry.name === 'route.ts') {
        const source = fs.readFileSync(full, 'utf8');
        const routePath = (prefix || '/').replace(/\[([^\]]+)\]/g, '{$1}');
        for (const method of HTTP_METHODS) {
          if (new RegExp(`export\\s+async\\s+function\\s+${method}\\b`).test(source)) {
            results.push({
              method,
              routePath,
              normalized: normalizeOperationKey(method, routePath),
              filePath: path.relative(process.cwd(), full).replace(/\\/g, '/'),
            });
          }
        }
      }
    }
  };
  walk(apiRootDir);
  return results.sort((a, b) => a.routePath.localeCompare(b.routePath) || a.method.localeCompare(b.method));
}

function parseCsvFirstTwoColumns(csvContent: string): Set<string> {
  const ops = new Set<string>();
  const lines = csvContent.split(/\r?\n/).filter((line) => line.trim().length > 0);
  for (let i = 1; i < lines.length; i++) {
    const row = lines[i]!;
    const match = row.match(/^"?([A-Z]+)"?,\s*"?([^",]+)"?/);
    if (match) {
      ops.add(normalizeOperationKey(match[1]!, match[2]!));
    }
  }
  return ops;
}

export function verifyOpenApiDrift(opts?: { requireMatrixCsv?: boolean }): {
  openApiCount: number;
  implementedCount: number;
  extensionCount: number;
  missingFromImplementation: string[];
  undocumentedRoutes: string[];
  staleExtensionRegistry: string[];
  matrixMismatches: string[];
} {
  const root = process.cwd();
  const specPath = path.resolve(root, 'DIU_Marketplace_API_Contract_OpenAPI_v1.2-draft.yaml');
  const apiDir = path.resolve(root, 'src/app/api/v1');
  const matrixPath = path.resolve(root, 'API_AUDIT_MATRIX.csv');

  const openApiOps = loadOpenApiOperations(specPath);
  const implemented = scanImplementedApiRoutes(apiDir);
  const implementedMap = new Map(implemented.map((r) => [r.normalized, r]));

  const missingFromImplementation: string[] = [];
  for (const [normKey, raw] of openApiOps.entries()) {
    if (!implementedMap.has(normKey)) {
      missingFromImplementation.push(`${raw.method} ${raw.path}`);
    }
  }

  const undocumentedRoutes: string[] = [];
  let extensionCount = 0;
  for (const r of implemented) {
    if (openApiOps.has(r.normalized)) continue;
    if (DOCUMENTED_EXTENSION_OPERATIONS.has(r.normalized)) {
      extensionCount++;
      continue;
    }
    undocumentedRoutes.push(`${r.method} ${r.routePath} (${r.filePath})`);
  }

  const staleExtensionRegistry: string[] = [];
  for (const extKey of DOCUMENTED_EXTENSION_OPERATIONS.keys()) {
    if (!implementedMap.has(extKey)) {
      staleExtensionRegistry.push(extKey);
    }
  }

  const matrixMismatches: string[] = [];
  if (fs.existsSync(matrixPath)) {
    const csvOps = parseCsvFirstTwoColumns(fs.readFileSync(matrixPath, 'utf8'));
    for (const r of implemented) {
      if (!csvOps.has(r.normalized)) {
        matrixMismatches.push(`MISSING_IN_CSV: ${r.method} ${r.routePath}`);
      }
    }
    for (const csvOp of csvOps) {
      if (!implementedMap.has(csvOp)) {
        matrixMismatches.push(`ORPHAN_IN_CSV: ${csvOp}`);
      }
    }
  } else if (opts?.requireMatrixCsv) {
    matrixMismatches.push('API_AUDIT_MATRIX.csv is missing.');
  }

  return {
    openApiCount: openApiOps.size,
    implementedCount: implemented.length,
    extensionCount,
    missingFromImplementation,
    undocumentedRoutes,
    staleExtensionRegistry,
    matrixMismatches,
  };
}

if (require.main === module) {
  const result = verifyOpenApiDrift();
  console.log(
    JSON.stringify(
      {
        openApiBaselineOps: result.openApiCount,
        implementedHttpOps: result.implementedCount,
        documentedExtensionOps: result.extensionCount,
        missingFromImplementation: result.missingFromImplementation.length,
        undocumentedRoutes: result.undocumentedRoutes.length,
        staleExtensionRegistry: result.staleExtensionRegistry.length,
        matrixMismatches: result.matrixMismatches.length,
      },
      null,
      2
    )
  );

  const errors: string[] = [];
  if (result.missingFromImplementation.length > 0) {
    errors.push(`Missing OpenAPI v1.2-draft operations: ${result.missingFromImplementation.join(', ')}`);
  }
  if (result.undocumentedRoutes.length > 0) {
    errors.push(`Undocumented routes outside OpenAPI v1.2-draft: ${result.undocumentedRoutes.join(', ')}`);
  }
  if (result.staleExtensionRegistry.length > 0) {
    errors.push(`Stale extension registry entries: ${result.staleExtensionRegistry.join(', ')}`);
  }
  if (result.matrixMismatches.length > 0) {
    errors.push(`API_AUDIT_MATRIX.csv drift: ${result.matrixMismatches.join(', ')}`);
  }

  if (errors.length > 0) {
    console.error(errors.join('\n'));
    process.exit(1);
  }
}
