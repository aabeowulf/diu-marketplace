import net from 'node:net';
import tls from 'node:tls';
import { getConfig } from '../env';

export interface SmtpMessage {
  to: string;
  subject: string;
  text: string;
  from?: string;
}

function readSmtpResponse(socket: net.Socket | tls.TLSSocket): Promise<{ code: number; lines: string }> {
  return new Promise((resolve, reject) => {
    let buffer = '';
    const onData = (chunk: Buffer) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split(/\r?\n/);
      // Wait for final line: "<3 digits><space>..."
      for (let i = lines.length - 1; i >= 0; i--) {
        const line = lines[i];
        if (!line) continue;
        if (/^\d{3} /.test(line)) {
          cleanup();
          resolve({ code: Number.parseInt(line.slice(0, 3), 10), lines: buffer });
          return;
        }
        break;
      }
    };
    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };
    const onTimeout = () => {
      cleanup();
      reject(new Error('SMTP socket timeout'));
    };
    const cleanup = () => {
      socket.off('data', onData);
      socket.off('error', onError);
      socket.off('timeout', onTimeout);
    };
    socket.on('data', onData);
    socket.once('error', onError);
    socket.once('timeout', onTimeout);
  });
}

async function sendCmd(
  socket: net.Socket | tls.TLSSocket,
  cmd: string,
  expectedCodes: number[]
): Promise<{ code: number; lines: string }> {
  socket.write(`${cmd}\r\n`);
  const res = await readSmtpResponse(socket);
  if (!expectedCodes.includes(res.code)) {
    throw new Error(`SMTP error on command (${cmd.split(' ')[0]}): ${res.code} ${res.lines.trim()}`);
  }
  return res;
}

/**
 * Dependency-free SMTP client supporting plain SMTP (e.g. local Mailpit 1025),
 * STARTTLS (587), implicit TLS (465), and AUTH PLAIN.
 */
export async function sendSmtpMail(msg: SmtpMessage): Promise<{ accepted: boolean; provider: string }> {
  const cfg = getConfig();
  if (!cfg.smtpHost) {
    throw new Error('SMTP_HOST is not configured');
  }

  const from = msg.from ?? cfg.smtpFrom;
  let socket: net.Socket | tls.TLSSocket = cfg.smtpSecure
    ? tls.connect({ host: cfg.smtpHost, port: cfg.smtpPort, servername: cfg.smtpHost })
    : net.connect({ host: cfg.smtpHost, port: cfg.smtpPort });

  socket.setTimeout(10_000);

  try {
    const banner = await readSmtpResponse(socket);
    if (banner.code !== 220) {
      throw new Error(`Unexpected SMTP banner: ${banner.code}`);
    }

    let usingTls = cfg.smtpSecure;
    const ehlo = await sendCmd(socket, 'EHLO diu-marketplace.local', [250]);

    if (!cfg.smtpSecure && ehlo.lines.toUpperCase().includes('STARTTLS') && cfg.smtpPort !== 1025) {
      await sendCmd(socket, 'STARTTLS', [220]);
      socket = tls.connect({ socket, servername: cfg.smtpHost });
      socket.setTimeout(10_000);
      await sendCmd(socket, 'EHLO diu-marketplace.local', [250]);
      usingTls = true;
    }

    if (cfg.smtpUser && cfg.smtpPass) {
      if (!usingTls) {
        throw new Error('Refusing SMTP AUTH PLAIN over an unencrypted TCP connection.');
      }
      const authToken = Buffer.from(`\0${cfg.smtpUser}\0${cfg.smtpPass}`, 'utf8').toString('base64');
      await sendCmd(socket, `AUTH PLAIN ${authToken}`, [235]);
    }

    const safeFrom = from.replace(/[\r\n<>]/g, '');
    const safeTo = msg.to.replace(/[\r\n<>]/g, '');
    await sendCmd(socket, `MAIL FROM:<${safeFrom}>`, [250]);
    await sendCmd(socket, `RCPT TO:<${safeTo}>`, [250, 251]);
    await sendCmd(socket, 'DATA', [354]);

    const bodyLines = [
      `From: <${safeFrom}>`,
      `To: <${safeTo}>`,
      `Subject: ${msg.subject.replace(/[\r\n]+/g, ' ')}`,
      `MIME-Version: 1.0`,
      `Content-Type: text/plain; charset=utf-8`,
      '',
      msg.text.replace(/\r?\n/g, '\r\n').replace(/^\./gm, '..'),
      '.',
    ].join('\r\n');

    await sendCmd(socket, bodyLines, [250]);
    await sendCmd(socket, 'QUIT', [221, 250]).catch(() => undefined);

    return { accepted: true, provider: `smtp://${cfg.smtpHost}:${cfg.smtpPort}` };
  } finally {
    socket.destroy();
  }
}
