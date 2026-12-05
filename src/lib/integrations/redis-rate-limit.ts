import net from 'node:net';
import tls from 'node:tls';
import { getConfig } from '../env';

/**
 * Minimal dependency-free Redis RESP2 client supporting INCR + PEXPIRE atomic windows
 * for distributed multi-instance rate limiting when REDIS_URL / RATE_LIMIT_BACKEND=redis is configured.
 */

function encodeRespCommand(args: string[]): string {
  return (
    `*${args.length}\r\n` +
    args.map((a) => `$${Buffer.byteLength(a)}\r\n${a}\r\n`).join('')
  );
}

function execRedisCommands(redisUrl: string, commands: string[][]): Promise<number[]> {
  return new Promise((resolve, reject) => {
    const u = new URL(redisUrl);
    const port = u.port ? Number.parseInt(u.port, 10) : 6379;
    const host = u.hostname || '127.0.0.1';
    const isTls = u.protocol === 'rediss:';
    const socket: net.Socket = isTls
      ? tls.connect({ host, port, servername: host })
      : net.connect({ host, port });
    socket.setTimeout(3000);

    const allCmds = [...commands];
    if (u.password) {
      const authCmd = u.username
        ? ['AUTH', decodeURIComponent(u.username), decodeURIComponent(u.password)]
        : ['AUTH', decodeURIComponent(u.password)];
      allCmds.unshift(authCmd);
    }

    const payload = allCmds.map(encodeRespCommand).join('');
    let received = '';
    const expectedReplies = allCmds.length;
    let settled = false;

    const fail = (err: Error) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      reject(err);
    };

    socket.once('connect', () => {
      socket.write(payload);
    });

    socket.on('data', (chunk) => {
      received += chunk.toString('utf8');
      const lastCrlf = received.lastIndexOf('\r\n');
      if (lastCrlf < 0) return;

      const completeLines = received.slice(0, lastCrlf).split('\r\n');
      for (const line of completeLines) {
        if (line.startsWith('-')) {
          fail(new Error(`Redis error: ${line.slice(1)}`));
          return;
        }
      }

      if (!received.endsWith('\r\n')) return;
      if (completeLines.length < expectedReplies) return;

      settled = true;
      socket.destroy();

      const startIdx = u.password ? 1 : 0;
      const numbers: number[] = [];
      for (let i = startIdx; i < completeLines.length; i++) {
        const line = completeLines[i]!;
        if (line.startsWith(':')) {
          const parsed = Number.parseInt(line.slice(1), 10);
          if (!Number.isFinite(parsed)) {
            reject(new Error(`Invalid Redis integer reply: ${line}`));
            return;
          }
          numbers.push(parsed);
        } else {
          numbers.push(1);
        }
      }
      resolve(numbers);
    });

    socket.once('timeout', () => {
      fail(new Error('Redis connection timeout'));
    });

    socket.once('error', (err) => {
      fail(err);
    });
  });
}

export async function checkRedisRateLimit(
  bucketKey: string,
  maxRequests: number,
  windowMs: number
): Promise<{ allowed: boolean; count: number; retryAfterSeconds: number }> {
  const cfg = getConfig();
  if (!cfg.redisUrl) {
    throw new Error('REDIS_URL is not configured');
  }

  const key = `diu:rl:${bucketKey}`;
  const [count] = await execRedisCommands(cfg.redisUrl, [
    ['INCR', key],
    ['PEXPIRE', key, String(windowMs), 'NX'],
  ]);

  const current = count ?? 1;
  return {
    allowed: current <= maxRequests,
    count: current,
    retryAfterSeconds: Math.max(1, Math.ceil(windowMs / 1000)),
  };
}
