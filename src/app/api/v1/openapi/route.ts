import fs from 'node:fs';
import path from 'node:path';
import yaml from 'js-yaml';
import { NextRequest, NextResponse } from 'next/server';
import { jsonError, resolveRequestId } from '@/lib/envelope';

export async function GET(req: NextRequest) {
  const requestId = resolveRequestId(req);
  try {
    const specPath = path.resolve(
      process.cwd(),
      'DIU_Marketplace_API_Contract_OpenAPI_v1.2-draft.yaml'
    );
    const raw = fs.readFileSync(specPath, 'utf8');
    const format = req.nextUrl.searchParams.get('format');
    if (format === 'yaml') {
      return new NextResponse(raw, {
        status: 200,
        headers: {
          'Content-Type': 'application/yaml; charset=utf-8',
          'X-Request-ID': requestId,
        },
      });
    }
    const parsed = yaml.load(raw);
    return NextResponse.json(parsed, {
      status: 200,
      headers: { 'X-Request-ID': requestId },
    });
  } catch (err) {
    return jsonError(err, requestId, '/api/v1/openapi');
  }
}
