import net from 'node:net';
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
    const socket = net.connect({ host, port });
    socket.setTimeout(3000);

    const allCmds = [...commands];
    if (u.password) {
      const authCmd = u.username ? ['AUTH', u.username, u.password] : ['AUTH', u.password];
      allCmds.unshift(authCmd);
    }

    const payload = allCmds.map(encodeRespCommand).join('');
    let received = '';
    const expectedReplies = allCmds.length;

    socket.once('connect', () => {
      socket.write(payload);
    });

    socket.on('data', (chunk) => {
      received += chunk.toString('utf8');
      const lines = received.split('\r\n').filter((l) => l.length > 0);
      if (lines.length >= expectedReplies) {
        socket.destroy();
        const numbers: number[] = [];
        const startIdx = u.password ? 1 : 0;
        for (let i = startIdx; i < lines.length; i++) {
          const line = lines[i]!;
          if (line.startsWith('-')) {
            reject(new Error(`Redis error: ${line.slice(1)}`));
            return;
          }
          if (line.startsWith(':')) {
            numbers.push(Number.parseInt(line.slice(1), 10));
          } else {
            numbers.push(1);
          }
        }
        resolve(numbers);
      }
    });

    socket.once('timeout', () => {
      socket.destroy();
      reject(new Error('Redis connection timeout'));
    });

    socket.once('error', (err) => {
      socket.destroy();
      reject(err);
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
