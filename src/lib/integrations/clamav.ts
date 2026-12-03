import net from 'node:net';
import { getConfig } from '../env';

export interface ClamAvScanResult {
  clean: boolean;
  signature?: string;
  rawReply: string;
}

/**
 * Real ClamAV clamd TCP zINSTREAM protocol client.
 * Fails closed (throws) when clamd is unreachable or returns an unexpected response.
 */
export function scanBufferWithClamAv(buf: Buffer): Promise<ClamAvScanResult> {
  const cfg = getConfig();
  return new Promise((resolve, reject) => {
    const socket = net.connect({ host: cfg.clamavHost, port: cfg.clamavPort });
    socket.setTimeout(15_000);

    let reply = '';
    socket.once('connect', () => {
      socket.write('zINSTREAM\0');
      const chunkSize = 64 * 1024;
      for (let offset = 0; offset < buf.length; offset += chunkSize) {
        const slice = buf.subarray(offset, Math.min(buf.length, offset + chunkSize));
        const lenBuf = Buffer.alloc(4);
        lenBuf.writeUInt32BE(slice.length, 0);
        socket.write(lenBuf);
        socket.write(slice);
      }
      const endBuf = Buffer.alloc(4);
      endBuf.writeUInt32BE(0, 0);
      socket.write(endBuf);
    });

    socket.on('data', (chunk) => {
      reply += chunk.toString('utf8');
    });

    socket.once('end', () => {
      const trimmed = reply.replace(/\0/g, '').trim();
      if (trimmed.endsWith('OK')) {
        resolve({ clean: true, rawReply: trimmed });
      } else if (trimmed.includes('FOUND')) {
        const sig = trimmed.replace(/^stream:\s*/, '').replace(/\s*FOUND$/, '').trim();
        resolve({ clean: false, signature: sig, rawReply: trimmed });
      } else {
        reject(new Error(`Unexpected clamd response: ${trimmed || 'empty'}`));
      }
    });

    socket.once('timeout', () => {
      socket.destroy();
      reject(new Error('ClamAV daemon scan timeout'));
    });

    socket.once('error', (err) => {
      socket.destroy();
      reject(err);
    });
  });
}
