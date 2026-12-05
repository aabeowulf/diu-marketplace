import { NextRequest } from 'next/server';
import { ZodSchema } from 'zod';
import { ApiException } from '../errors';
import { parseStrictJson } from '../envelope';

export async function validateRequestBody<T>(
  req: NextRequest,
  schema: ZodSchema<T>
): Promise<T> {
  const raw = await parseStrictJson(req);
  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    throw new ApiException({
      status: 422,
      code: 'VALIDATION_FAILED',
      message: 'One or more request fields failed validation.',
      details: parsed.error.issues.map((issue) => ({
        path: issue.path.join('.') || 'body',
        code: issue.code.toUpperCase(),
        message: issue.message,
      })),
    });
  }
  return parsed.data;
}

export function assertUuid(val: string, fieldName = 'id'): string {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(val)
  ) {
    throw new ApiException({
      status: 400,
      code: 'BAD_REQUEST',
      message: `Invalid UUID format for ${fieldName}.`,
    });
  }
  return val;
}

export function parseEnumParam<T extends string>(
  raw: string | null,
  allowed: readonly T[],
  fieldName: string
): T | undefined {
  if (!raw) return undefined;
  if ((allowed as readonly string[]).includes(raw)) {
    return raw as T;
  }
  throw new ApiException({
    status: 400,
    code: 'BAD_REQUEST',
    message: `Invalid value for ${fieldName}.`,
  });
}

export function parseIsoDateParam(raw: string | null, fieldName: string): Date | undefined {
  if (!raw) return undefined;
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) {
    throw new ApiException({
      status: 400,
      code: 'BAD_REQUEST',
      message: `Invalid ISO date for ${fieldName}.`,
    });
  }
  return d;
}
