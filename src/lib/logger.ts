/**
 * Structured logger following WF-17 & DATA-027:
 * Never logs passwords, tokens, raw student IDs, raw eligibility evidence, or secrets.
 */

const REDACTED_KEYS = new Set([
  'password',
  'passwordhash',
  'token',
  'uploadtoken',
  'bearertoken',
  'csrftoken',
  'authorization',
  'cookie',
  'secret',
  'sessionsecret',
  'csrfsecret',
  'databaseurl',
  'smtppass',
  's3secretaccesskey',
  'diuoidcclientsecret',
  'mfatotpsecretref',
  'mfatotpsecretrf',
  'storageobjectref',
  'rawstudentid',
  'evidencereferences',
  'supportingreferences',
  'devverificationtoken',
  'devresettoken',
]);

const REDACTED_SUBSTRING = /password|secret|token|cookie|authorization|credential|privatekey|apikey|rawstudentid/i;

function redactValue(key: string, val: unknown): unknown {
  if (REDACTED_KEYS.has(key.toLowerCase()) || REDACTED_SUBSTRING.test(key)) {
    return '[REDACTED]';
  }
  if (Array.isArray(val)) {
    return val.map((item) =>
      typeof item === 'object' && item !== null ? redactObject(item as Record<string, unknown>) : item
    );
  }
  if (typeof val === 'object' && val !== null) {
    return redactObject(val as Record<string, unknown>);
  }
  return val;
}

export function redactObject(obj: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    out[k] = redactValue(k, v);
  }
  return out;
}

export type LogLevel = 'info' | 'warn' | 'error';

export function logEvent(
  level: LogLevel,
  message: string,
  meta: Record<string, unknown> = {}
): void {
  if (process.env.NODE_ENV === 'test' && process.env.TEST_VERBOSE_LOGS !== 'true') {
    return;
  }
  const entry = {
    ts: new Date().toISOString(),
    level,
    msg: message,
    ...redactObject(meta),
  };
  const serialized = JSON.stringify(entry);
  if (level === 'error') {
    console.error(serialized);
  } else if (level === 'warn') {
    console.warn(serialized);
  } else {
    console.info(serialized);
  }
}
