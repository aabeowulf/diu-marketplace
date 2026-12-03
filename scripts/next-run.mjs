import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const mode = process.argv[2] ?? 'build';
const extraArgs = process.argv.slice(3);

const env = { ...process.env };
if (process.platform === 'win32' && !env.NEXT_TEST_WASM_DIR) {
  const wasmDir = path.resolve(process.cwd(), 'node_modules', '@next', 'swc-wasm-nodejs');
  if (fs.existsSync(wasmDir)) {
    env.NEXT_TEST_WASM_DIR = wasmDir;
  }
}

const nextBin = path.resolve(process.cwd(), 'node_modules', 'next', 'dist', 'bin', 'next');
const args = [nextBin, mode];
if (mode === 'build' || mode === 'dev') {
  if (!extraArgs.includes('--webpack') && !extraArgs.includes('--turbo') && !extraArgs.includes('--turbopack')) {
    args.push('--webpack');
  }
}
args.push(...extraArgs);

const result = spawnSync(process.execPath, args, {
  stdio: 'inherit',
  env,
});

process.exit(result.status ?? 1);
