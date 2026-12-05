import http from 'node:http';
import net from 'node:net';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { processAndStripImageMetadata } from '../../src/lib/integrations/image-processor';
import { scanBufferWithClamAv } from '../../src/lib/integrations/clamav';
import { sendSmtpMail } from '../../src/lib/integrations/smtp';
import { checkRateLimitDistributed } from '../../src/lib/rate-limit';
import {
  deletePrivateObject,
  getPrivateObject,
  putPrivateObject,
} from '../../src/lib/integrations/storage';
import {
  assertOidcConfigured,
  buildOidcAuthorizationUrl,
  extractInstitutionalClaims,
  generatePkcePair,
} from '../../src/lib/integrations/oidc';

describe('Isolated External Integration Adapters (Protocol & Fail-Closed Verification)', () => {
  it('strips PNG ancillary tEXt/eXIf metadata and JPEG APP1 EXIF segments cleanly', () => {
    // 1. Minimal PNG with an injected tEXt chunk (GPS/author leak simulation)
    const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const ihdr = Buffer.from('0000000d4948445200000001000000010802000000907753de', 'hex');
    const textPayload = Buffer.from('Author\0GPS_LAT_23.876', 'latin1');
    const textChunk = Buffer.alloc(12 + textPayload.length);
    textChunk.writeUInt32BE(textPayload.length, 0);
    textChunk.write('tEXt', 4, 4, 'ascii');
    textPayload.copy(textChunk, 8);
    const iend = Buffer.from('0000000049454e44ae426082', 'hex');

    const dirtyPng = Buffer.concat([sig, ihdr, textChunk, iend]);
    const cleanPng = processAndStripImageMetadata(dirtyPng, 'image/png');
    assert.equal(cleanPng.mime, 'image/png');
    assert.equal(cleanPng.strippedMetadataBytes, textChunk.length);
    assert.equal(cleanPng.bytes.includes('GPS_LAT_23.876'), false);
    assert.equal(cleanPng.width, 1);
    assert.equal(cleanPng.height, 1);

    // 2. Minimal JPEG with APP1 EXIF segment + SOF0 + SOS
    const soi = Buffer.from([0xff, 0xd8]);
    const app1Body = Buffer.from('Exif\0\0CanonEOS_SecretOwner', 'latin1');
    const app1 = Buffer.concat([
      Buffer.from([0xff, 0xe1]),
      Buffer.from([(app1Body.length + 2) >> 8, (app1Body.length + 2) & 0xff]),
      app1Body,
    ]);
    const sof0 = Buffer.from('ffc0000b080010002001011100', 'hex');
    const sos = Buffer.from('ffda0008010100003f00abcdffd9', 'hex');
    const dirtyJpg = Buffer.concat([soi, app1, sof0, sos]);
    const cleanJpg = processAndStripImageMetadata(dirtyJpg, 'image/jpeg');
    assert.equal(cleanJpg.mime, 'image/jpeg');
    assert.equal(cleanJpg.strippedMetadataBytes, app1.length);
    assert.equal(cleanJpg.bytes.includes('CanonEOS_SecretOwner'), false);
    assert.equal(cleanJpg.width, 32);
    assert.equal(cleanJpg.height, 16);
  });

  it('communicates with ClamAV TCP zINSTREAM daemon and fails closed when unreachable', async () => {
    const server = net.createServer((socket) => {
      const chunks: Buffer[] = [];
      socket.on('data', (d) => {
        chunks.push(d);
        const all = Buffer.concat(chunks);
        // Check end-of-stream 4 zero bytes after zINSTREAM\0
        if (all.length >= 18 && all.subarray(all.length - 4).readUInt32BE(0) === 0) {
          const text = all.toString('latin1');
          if (text.includes('EICAR-TEST')) {
            socket.end('stream: Win.Test.EICAR_HDB-1 FOUND\0');
          } else {
            socket.end('stream: OK\0');
          }
        }
      });
    });

    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const port = (server.address() as net.AddressInfo).port;
    const prevHost = process.env.CLAMAV_HOST;
    const prevPort = process.env.CLAMAV_PORT;

    try {
      process.env.CLAMAV_HOST = '127.0.0.1';
      process.env.CLAMAV_PORT = String(port);

      const okRes = await scanBufferWithClamAv(Buffer.from('clean-image-bytes'));
      assert.equal(okRes.clean, true);

      const badRes = await scanBufferWithClamAv(Buffer.from('EICAR-TEST-PAYLOAD'));
      assert.equal(badRes.clean, false);
      assert.match(badRes.signature ?? '', /EICAR/);
    } finally {
      server.close();
      if (prevHost === undefined) delete process.env.CLAMAV_HOST;
      else process.env.CLAMAV_HOST = prevHost;
      if (prevPort === undefined) delete process.env.CLAMAV_PORT;
      else process.env.CLAMAV_PORT = prevPort;
    }

    // Fail-closed on closed port
    process.env.CLAMAV_HOST = '127.0.0.1';
    process.env.CLAMAV_PORT = String(port);
    await assert.rejects(() => scanBufferWithClamAv(Buffer.from('abc')));
  });

  it('sends mail cleanly via SMTP protocol socket (Mailpit / SMTP staging compatible)', async () => {
    let capturedData = '';
    const smtpServer = net.createServer((socket) => {
      let inData = false;
      socket.write('220 staging-mailpit ESMTP\r\n');
      socket.on('data', (chunk) => {
        const text = chunk.toString('utf8');
        if (inData) {
          capturedData += text;
          if (capturedData.includes('\r\n.\r\n')) {
            inData = false;
            socket.write('250 2.0.0 Ok: queued\r\n');
          }
          return;
        }
        const upper = text.trim().toUpperCase();
        if (upper.startsWith('EHLO')) socket.write('250-staging-mailpit\r\n250 SIZE 10485760\r\n');
        else if (upper.startsWith('MAIL FROM') || upper.startsWith('RCPT TO')) {
          socket.write('250 2.1.0 Ok\r\n');
        } else if (upper === 'DATA') {
          inData = true;
          socket.write('354 End data with <CR><LF>.<CR><LF>\r\n');
        } else if (upper === 'QUIT') {
          socket.end('221 Bye\r\n');
        }
      });
    });

    await new Promise<void>((resolve) => smtpServer.listen(0, '127.0.0.1', resolve));
    const port = (smtpServer.address() as net.AddressInfo).port;
    const prevHost = process.env.SMTP_HOST;
    const prevPort = process.env.SMTP_PORT;

    try {
      process.env.SMTP_HOST = '127.0.0.1';
      process.env.SMTP_PORT = String(port);
      const res = await sendSmtpMail({
        to: 'student@diu.edu.bd',
        subject: 'Verify DIU Email',
        text: 'Confirmation token: sample-dev-token',
      });
      assert.equal(res.accepted, true);
      assert.match(capturedData, /Subject: Verify DIU Email/);
      assert.match(capturedData, /student@diu\.edu\.bd/);
    } finally {
      smtpServer.close();
      if (prevHost === undefined) delete process.env.SMTP_HOST;
      else process.env.SMTP_HOST = prevHost;
      if (prevPort === undefined) delete process.env.SMTP_PORT;
      else process.env.SMTP_PORT = prevPort;
    }
  });

  it('enforces distributed Redis RESP2 rate limiting and rejects over-limit requests', async () => {
    const counts = new Map<string, number>();
    const redisServer = net.createServer((socket) => {
      socket.on('data', (chunk) => {
        const str = chunk.toString('utf8');
        let reply = '';
        if (str.includes('INCR')) {
          const next = (counts.get('key') ?? 0) + 1;
          counts.set('key', next);
          reply += `:${next}\r\n`;
        }
        if (str.includes('PEXPIRE')) {
          reply += ':1\r\n';
        }
        if (reply) socket.write(reply);
      });
    });

    await new Promise<void>((resolve) => redisServer.listen(0, '127.0.0.1', resolve));
    const port = (redisServer.address() as net.AddressInfo).port;
    const prevRedis = process.env.REDIS_URL;
    const prevBackend = process.env.RATE_LIMIT_BACKEND;
    const prevRpm = process.env.RATE_LIMIT_AUTH_RPM;

    try {
      process.env.REDIS_URL = `redis://127.0.0.1:${port}`;
      process.env.RATE_LIMIT_BACKEND = 'redis';
      process.env.RATE_LIMIT_AUTH_RPM = '2';

      const makeReq = () =>
        new NextRequest(new URL('http://localhost:3000/api/v1/auth/login'), {
          headers: { 'x-enforce-rate-limit': 'true', 'x-real-ip': '203.0.113.10' },
        });

      await checkRateLimitDistributed(makeReq(), 'auth');
      await checkRateLimitDistributed(makeReq(), 'auth');
      await assert.rejects(() => checkRateLimitDistributed(makeReq(), 'auth'), /Too many requests/);
    } finally {
      redisServer.close();
      if (prevRedis === undefined) delete process.env.REDIS_URL;
      else process.env.REDIS_URL = prevRedis;
      if (prevBackend === undefined) delete process.env.RATE_LIMIT_BACKEND;
      else process.env.RATE_LIMIT_BACKEND = prevBackend;
      if (prevRpm === undefined) delete process.env.RATE_LIMIT_AUTH_RPM;
      else process.env.RATE_LIMIT_AUTH_RPM = prevRpm;
    }
  });

  it('signs SigV4 requests cleanly to private S3-compatible quarantine and approved buckets', async () => {
    const store = new Map<string, Buffer>();
    let sawSigV4Header = false;
    const s3Server = http.createServer(async (req, res) => {
      if (req.headers.authorization?.startsWith('AWS4-HMAC-SHA256 Credential=')) {
        sawSigV4Header = true;
      }
      const key = req.url ?? '/';
      if (req.method === 'PUT') {
        const chunks: Buffer[] = [];
        for await (const c of req) chunks.push(c as Buffer);
        store.set(key, Buffer.concat(chunks));
        res.writeHead(200).end();
      } else if (req.method === 'GET') {
        const val = store.get(key);
        if (!val) res.writeHead(404).end();
        else res.writeHead(200).end(val);
      } else if (req.method === 'DELETE') {
        store.delete(key);
        res.writeHead(204).end();
      } else {
        res.writeHead(405).end();
      }
    });

    await new Promise<void>((resolve) => s3Server.listen(0, '127.0.0.1', resolve));
    const port = (s3Server.address() as net.AddressInfo).port;
    const prev = {
      MEDIA_STORAGE_BACKEND: process.env.MEDIA_STORAGE_BACKEND,
      S3_ENDPOINT: process.env.S3_ENDPOINT,
      S3_ACCESS_KEY_ID: process.env.S3_ACCESS_KEY_ID,
      S3_SECRET_ACCESS_KEY: process.env.S3_SECRET_ACCESS_KEY,
    };

    try {
      process.env.MEDIA_STORAGE_BACKEND = 's3';
      process.env.S3_ENDPOINT = `http://127.0.0.1:${port}`;
      process.env.S3_ACCESS_KEY_ID = 'staging-test-access';
      process.env.S3_SECRET_ACCESS_KEY = 'staging-test-secret';

      await putPrivateObject('quarantine', 'shop1/item.png', Buffer.from('png-bytes'), 'image/png');
      assert.equal(sawSigV4Header, true);
      assert.equal((await getPrivateObject('quarantine', 'shop1/item.png'))?.toString(), 'png-bytes');
      assert.equal(await getPrivateObject('approved', 'shop1/item.png'), null);
      await deletePrivateObject('quarantine', 'shop1/item.png');
      assert.equal(await getPrivateObject('quarantine', 'shop1/item.png'), null);
    } finally {
      s3Server.close();
      Object.entries(prev).forEach(([k, v]) => {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      });
    }
  });

  it('builds valid PKCE S256 OIDC URLs, validates institutional emails, and fails closed when disabled', () => {
    assert.throws(() => assertOidcConfigured(), /not enabled/);
    const pkce = generatePkcePair();
    assert.ok(pkce.codeVerifier.length >= 32);
    assert.ok(pkce.codeChallenge.length >= 32);

    const url = buildOidcAuthorizationUrl({
      discovery: {
        issuer: 'https://sso.diu.edu.bd',
        authorization_endpoint: 'https://sso.diu.edu.bd/oauth2/authorize',
        token_endpoint: 'https://sso.diu.edu.bd/oauth2/token',
        jwks_uri: 'https://sso.diu.edu.bd/.well-known/jwks.json',
      },
      clientId: 'diu-marketplace-client',
      redirectUri: 'https://marketplace.diu.edu.bd/api/v1/auth/oidc/callback',
      state: 'state-xyz',
      nonce: 'nonce-123',
      codeChallenge: pkce.codeChallenge,
    });
    assert.match(url, /code_challenge_method=S256/);

    const diuClaim = extractInstitutionalClaims({
      sub: 'diu-123',
      email: 'Student@diu.edu.bd',
      email_verified: true,
      name: 'Student One',
    });
    assert.equal(diuClaim.institutionalDomainMatch, true);
    assert.equal(extractInstitutionalClaims({ sub: 'ext-1', email: 'user@gmail.com' }).institutionalDomainMatch, false);
  });

  it('strips WebP EXIF/XMP metadata cleanly and fails closed on truncated/malformed images', () => {
    // Minimal RIFF WEBP with VP8X (EXIF+XMP bits 0x0c, width=2, height=3), EXIF chunk, XMP chunk, and VP8 payload
    const vp8xData = Buffer.alloc(10, 0);
    vp8xData[0] = 0x0c; // EXIF (0x08) + XMP (0x04)
    vp8xData.writeUIntLE(1, 4, 3); // width - 1 => width = 2
    vp8xData.writeUIntLE(2, 7, 3); // height - 1 => height = 3
    const makeChunk = (tag: string, payload: Buffer) => {
      const hdr = Buffer.alloc(8);
      hdr.write(tag, 0, 4, 'ascii');
      hdr.writeUInt32LE(payload.length, 4);
      const pad = payload.length % 2 === 1 ? Buffer.from([0]) : Buffer.alloc(0);
      return Buffer.concat([hdr, payload, pad]);
    };
    const body = Buffer.concat([
      makeChunk('VP8X', vp8xData),
      makeChunk('EXIF', Buffer.from('GPS_SECRET_WEP_23.8', 'latin1')),
      makeChunk('XMP ', Buffer.from('<x:xmpmeta>SecretOwner</x:xmpmeta>', 'latin1')),
      makeChunk('VP8 ', Buffer.from('11223344', 'hex')),
    ]);
    const riffHdr = Buffer.alloc(12);
    riffHdr.write('RIFF', 0, 4, 'ascii');
    riffHdr.writeUInt32LE(4 + body.length, 4);
    riffHdr.write('WEBP', 8, 4, 'ascii');

    const dirtyWebp = Buffer.concat([riffHdr, body]);
    const cleanWebp = processAndStripImageMetadata(dirtyWebp, 'image/webp');
    assert.equal(cleanWebp.mime, 'image/webp');
    assert.equal(cleanWebp.bytes.includes('GPS_SECRET_WEP'), false);
    assert.equal(cleanWebp.bytes.includes('SecretOwner'), false);
    assert.ok(cleanWebp.strippedMetadataBytes > 20);
    assert.equal(cleanWebp.width, 2);
    assert.equal(cleanWebp.height, 3);

    // Malformed / truncated inputs fail closed
    assert.throws(() => processAndStripImageMetadata(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), 'image/png'));
    assert.throws(() => processAndStripImageMetadata(Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x10]), 'image/jpeg'));
    assert.throws(() => processAndStripImageMetadata(Buffer.from('RIFF\x10\x00\x00\x00WEBPbad!', 'latin1'), 'image/webp'));
  });

  it('buffers split TCP RESP2 replies, rejects Redis AUTH errors, and blocks X-Forwarded-For spoofing', async () => {
    // 1. Split-chunk RESP2 buffering + -ERR AUTH fail-closed
    let rejectNextAuth = false;
    const splitRedis = net.createServer((socket) => {
      socket.on('data', (chunk) => {
        const str = chunk.toString('utf8');
        if (str.includes('AUTH')) {
          if (rejectNextAuth) {
            socket.write('-ERR invalid password\r\n');
            return;
          }
          // Send fragmented single-line replies across 2 TCP writes
          socket.write('+OK\r');
          setTimeout(() => {
            socket.write('\n:1\r\n:1\r\n');
          }, 15);
          return;
        }
        if (str.includes('INCR')) {
          socket.write(':1\r\n:1\r\n');
        }
      });
    });

    await new Promise<void>((resolve) => splitRedis.listen(0, '127.0.0.1', resolve));
    const port = (splitRedis.address() as net.AddressInfo).port;
    const prev = {
      REDIS_URL: process.env.REDIS_URL,
      RATE_LIMIT_BACKEND: process.env.RATE_LIMIT_BACKEND,
      RATE_LIMIT_AUTH_RPM: process.env.RATE_LIMIT_AUTH_RPM,
      TRUSTED_PROXY: process.env.TRUSTED_PROXY,
    };

    try {
      process.env.REDIS_URL = `redis://:secretpass@127.0.0.1:${port}`;
      process.env.RATE_LIMIT_BACKEND = 'redis';
      process.env.RATE_LIMIT_AUTH_RPM = '2';

      await checkRateLimitDistributed(
        new NextRequest(new URL('http://localhost:3000/api/v1/auth/login'), {
          headers: { 'x-enforce-rate-limit': 'true', 'x-real-ip': '198.51.100.1' },
        }),
        'auth'
      );

      rejectNextAuth = true;
      await assert.rejects(
        () =>
          checkRateLimitDistributed(
            new NextRequest(new URL('http://localhost:3000/api/v1/auth/login'), {
              headers: { 'x-enforce-rate-limit': 'true', 'x-real-ip': '198.51.100.2' },
            }),
            'auth'
          ),
        /Redis error: ERR invalid password/
      );

      // 2. Memory limiter ignores spoofed X-Forwarded-For unless TRUSTED_PROXY=true
      process.env.RATE_LIMIT_BACKEND = 'memory';
      delete process.env.REDIS_URL;
      delete process.env.TRUSTED_PROXY;
      const makeSpoofReq = (ip: string) =>
        new NextRequest(new URL('http://localhost:3000/api/v1/auth/login'), {
          headers: { 'x-enforce-rate-limit': 'true', 'x-forwarded-for': ip },
        });
      await checkRateLimitDistributed(makeSpoofReq('1.1.1.1'), 'auth');
      await checkRateLimitDistributed(makeSpoofReq('2.2.2.2'), 'auth');
      await assert.rejects(() => checkRateLimitDistributed(makeSpoofReq('3.3.3.3'), 'auth'), /Too many requests/);
    } finally {
      splitRedis.close();
      Object.entries(prev).forEach(([k, v]) => {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      });
    }
  });
});
