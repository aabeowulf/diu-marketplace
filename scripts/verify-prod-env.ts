import { validateProductionEnvironment, type ProductionEnvCheckResult } from '../src/lib/env';

function runValidationSafely(): ProductionEnvCheckResult {
  const secretKeys = ['SESSION_SECRET', 'CSRF_SECRET'] as const;
  const original: Record<string, string | undefined> = {};
  const secretErrors: string[] = [];

  for (const key of secretKeys) {
    original[key] = process.env[key];
    const val = process.env[key];
    if (!val || val.length < 16) {
      secretErrors.push(
        !val
          ? `Missing required security environment variable: ${key}`
          : `${key} must be a >= 32-character non-placeholder random secret.`
      );
      process.env[key] = 'CHANGE_ME_TEMP_PROBE_000000000000';
    }
  }

  try {
    const res = validateProductionEnvironment();
    const filteredErrors = res.errors.filter(
      (msg) => !secretErrors.some((se) => msg.includes(se.includes('SESSION_SECRET') ? 'SESSION_SECRET' : 'CSRF_SECRET'))
    );
    const mergedErrors = [...secretErrors, ...filteredErrors];
    return {
      valid: mergedErrors.length === 0 && res.valid,
      errors: mergedErrors,
      warnings: res.warnings,
    };
  } catch (err) {
    return {
      valid: false,
      errors: [
        ...secretErrors,
        err instanceof Error ? err.message : 'Production environment validation failed.',
      ],
      warnings: [],
    };
  } finally {
    for (const key of secretKeys) {
      if (original[key] === undefined) delete process.env[key];
      else process.env[key] = original[key];
    }
  }
}

const res = runValidationSafely();
console.log(JSON.stringify(res, null, 2));
if (!res.valid) {
  process.exit(1);
}
