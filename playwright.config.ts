import fs from 'node:fs';
import path from 'node:path';
import { defineConfig } from '@playwright/test';

function resolveLocalChromium(): string | undefined {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    return process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  }
  const base =
    process.platform === 'win32'
      ? path.join(process.env.LOCALAPPDATA ?? '', 'ms-playwright')
      : path.join(process.env.HOME ?? '', '.cache', 'ms-playwright');
  if (!base || !fs.existsSync(base)) return undefined;
  const entries = fs.readdirSync(base).filter((d) => d.startsWith('chromium-')).sort().reverse();
  for (const dir of entries) {
    const winBin = path.join(base, dir, 'chrome-win64', 'chrome.exe');
    if (fs.existsSync(winBin)) return winBin;
    const linuxBin = path.join(base, dir, 'chrome-linux', 'chrome');
    if (fs.existsSync(linuxBin)) return linuxBin;
  }
  return undefined;
}

const executablePath = resolveLocalChromium();

export default defineConfig({
  testDir: './tests/e2e',
  timeout: 45_000,
  use: {
    baseURL: process.env.PLAYWRIGHT_BASE_URL ?? 'http://127.0.0.1:3000',
    trace: 'on-first-retry',
    launchOptions: executablePath ? { executablePath } : undefined,
  },
  webServer:
    process.env.PLAYWRIGHT_SKIP_WEBSERVER === 'true'
      ? undefined
      : {
          command: 'npm run start',
          url: 'http://127.0.0.1:3000/api/v1/health',
          reuseExistingServer: !process.env.CI,
          timeout: 60_000,
          env: {
            USE_PGLITE: process.env.USE_PGLITE ?? 'true',
            ...(process.env.DATABASE_URL ? { DATABASE_URL: process.env.DATABASE_URL } : {}),
            ...(process.env.REDIS_URL ? { REDIS_URL: process.env.REDIS_URL } : {}),
            ...(process.env.RATE_LIMIT_BACKEND ? { RATE_LIMIT_BACKEND: process.env.RATE_LIMIT_BACKEND } : {}),
            ...(process.env.MEDIA_STORAGE_BACKEND ? { MEDIA_STORAGE_BACKEND: process.env.MEDIA_STORAGE_BACKEND } : {}),
            ...(process.env.S3_ENDPOINT ? { S3_ENDPOINT: process.env.S3_ENDPOINT } : {}),
            ...(process.env.S3_ACCESS_KEY_ID ? { S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID } : {}),
            ...(process.env.S3_SECRET_ACCESS_KEY ? { S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY } : {}),
            ...(process.env.MEDIA_SCANNER_MODE ? { MEDIA_SCANNER_MODE: process.env.MEDIA_SCANNER_MODE } : {}),
            ...(process.env.CLAMAV_HOST ? { CLAMAV_HOST: process.env.CLAMAV_HOST } : {}),
            ...(process.env.CLAMAV_PORT ? { CLAMAV_PORT: process.env.CLAMAV_PORT } : {}),
            ...(process.env.EMAIL_ADAPTER_MODE ? { EMAIL_ADAPTER_MODE: process.env.EMAIL_ADAPTER_MODE } : {}),
            ...(process.env.SMTP_HOST ? { SMTP_HOST: process.env.SMTP_HOST } : {}),
            ...(process.env.SMTP_PORT ? { SMTP_PORT: process.env.SMTP_PORT } : {}),
            NODE_ENV: 'production',
            APP_URL: 'http://127.0.0.1:3000',
            SESSION_SECRET: 'playwright-local-e2e-session-secret-01',
            CSRF_SECRET: 'playwright-local-e2e-csrf-secret-02',
            ALLOW_DEV_MFA_STUB: 'true',
          },
        },
});
