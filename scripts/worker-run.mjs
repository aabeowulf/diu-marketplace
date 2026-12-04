import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const compiledWorker = path.resolve(process.cwd(), 'dist-worker', 'workers', 'run-once.js');
if (fs.existsSync(compiledWorker)) {
  const result = spawnSync(process.execPath, [compiledWorker, ...process.argv.slice(2)], {
    stdio: 'inherit',
    env: process.env,
  });
  process.exit(result.status ?? 1);
}

const tsxCli = path.resolve(process.cwd(), 'node_modules', 'tsx', 'dist', 'cli.mjs');
const workerEntry = path.resolve(process.cwd(), 'src', 'workers', 'run-once.ts');
if (!fs.existsSync(tsxCli)) {
  console.error('Worker runtime error: neither dist-worker/workers/run-once.js nor dev tsx CLI is present.');
  process.exit(1);
}

const result = spawnSync(process.execPath, [tsxCli, workerEntry, ...process.argv.slice(2)], {
  stdio: 'inherit',
  env: process.env,
});
process.exit(result.status ?? 1);
