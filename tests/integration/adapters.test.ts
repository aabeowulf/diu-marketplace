import crypto from 'node:crypto';
import http from 'node:http';
import net from 'node:net';
import zlib from 'node:zlib';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import jpeg from 'jpeg-js';
import { NextRequest } from 'next/server';
import {
  extractImageDimensions,
  generateSanitizedDerivatives,
  processAndStripImageMetadata,
} from '../../src/lib/integrations/image-processor';
import { scanBufferWithClamAv } from '../../src/lib/integrations/clamav';
import { sendSmtpMail } from '../../src/lib/integrations/smtp';
import { checkRateLimitDistributed, extractClientIp } from '../../src/lib/rate-limit';
import { claimRedisKeyOnce } from '../../src/lib/integrations/redis-rate-limit';
import {
  deletePrivateObject,
  getPrivateObject,
  putPrivateObject,
} from '../../src/lib/integrations/storage';
import {
  assertOidcConfigured,
  buildOidcAuthorizationUrl,
  clearConsumedOidcTxMemoryForTests,
  clearOidcJwksCache,
  consumeOidcTransactionOnce,
  createOidcTransactionToken,
  extractInstitutionalClaims,
  generatePkcePair,
  verifyOidcIdToken,
  verifyOidcTransactionToken,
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

  it('verifies OIDC RS256 JWKS signatures, rejects tampered/expired/none tokens, and seals transactions', async () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const pubJwk = publicKey.export({ format: 'jwk' }) as Record<string, unknown>;
    pubJwk.kid = 'diu-key-1';
    pubJwk.use = 'sig';
    pubJwk.alg = 'RS256';

    const discovery = {
      issuer: 'https://sso.diu.edu.bd',
      authorization_endpoint: 'https://sso.diu.edu.bd/oauth2/authorize',
      token_endpoint: 'https://sso.diu.edu.bd/oauth2/token',
      jwks_uri: 'https://sso.diu.edu.bd/.well-known/jwks.json',
    };

    const signJwt = (hdr: Record<string, unknown>, payload: Record<string, unknown>) => {
      const h = Buffer.from(JSON.stringify(hdr)).toString('base64url');
      const p = Buffer.from(JSON.stringify(payload)).toString('base64url');
      const sig = crypto.sign('RSA-SHA256', Buffer.from(`${h}.${p}`), privateKey).toString('base64url');
      return `${h}.${p}.${sig}`;
    };

    const nowSec = Math.floor(Date.now() / 1000);
    const validJwt = signJwt(
      { alg: 'RS256', kid: 'diu-key-1', typ: 'JWT' },
      {
        iss: 'https://sso.diu.edu.bd',
        sub: 'student-oidc-01',
        aud: 'diu-client',
        nonce: 'nonce-abc',
        email: 'rafiq.oidc@diu.edu.bd',
        email_verified: true,
        exp: nowSec + 300,
        iat: nowSec,
      }
    );

    const verified = await verifyOidcIdToken({
      idToken: validJwt,
      discovery,
      clientId: 'diu-client',
      expectedNonce: 'nonce-abc',
      jwksOverride: { keys: [pubJwk as unknown as { kty: string }] },
    });
    assert.equal(verified.sub, 'student-oidc-01');

    // Negative cases: nonce mismatch, wrong audience, expired, alg=none
    await assert.rejects(
      () =>
        verifyOidcIdToken({
          idToken: validJwt,
          discovery,
          clientId: 'diu-client',
          expectedNonce: 'wrong-nonce',
          jwksOverride: { keys: [pubJwk as unknown as { kty: string }] },
        }),
      /nonce mismatch/
    );
    await assert.rejects(
      () =>
        verifyOidcIdToken({
          idToken: validJwt,
          discovery,
          clientId: 'other-client',
          expectedNonce: 'nonce-abc',
          jwksOverride: { keys: [pubJwk as unknown as { kty: string }] },
        }),
      /audience mismatch/
    );
    const expiredJwt = signJwt(
      { alg: 'RS256', kid: 'diu-key-1' },
      { iss: 'https://sso.diu.edu.bd', sub: 's1', aud: 'diu-client', nonce: 'n1', exp: nowSec - 120 }
    );
    await assert.rejects(
      () =>
        verifyOidcIdToken({
          idToken: expiredJwt,
          discovery,
          clientId: 'diu-client',
          expectedNonce: 'n1',
          jwksOverride: { keys: [pubJwk as unknown as { kty: string }] },
        }),
      /expired/
    );
    const noneJwt = `${Buffer.from(JSON.stringify({ alg: 'none' })).toString('base64url')}.${Buffer.from(JSON.stringify({ sub: 'x' })).toString('base64url')}.`;
    await assert.rejects(
      () =>
        verifyOidcIdToken({
          idToken: noneJwt,
          discovery,
          clientId: 'diu-client',
          expectedNonce: 'n1',
          jwksOverride: { keys: [pubJwk as unknown as { kty: string }] },
        }),
      /Unsupported/
    );

    const sealed = createOidcTransactionToken({
      state: 's-1',
      nonce: 'n-1',
      codeVerifier: 'ver-1',
      next: '/dashboard',
    });
    const unsealed = verifyOidcTransactionToken(sealed);
    assert.equal(unsealed?.codeVerifier, 'ver-1');
    assert.equal(verifyOidcTransactionToken(`${sealed.slice(0, -2)}xx`), null);
  });

  it('downscales oversized PNG/JPEG/WebP images proportionally, strips EXIF/XMP, and rejects 5000px bombs', async () => {
    // Build real 1600x800 PNG (exceeds 1200 CARD & 400 THUMB bounds cleanly)
    const w = 1600;
    const h = 800;
    const raw = Buffer.alloc((w * 4 + 1) * h, 180);
    for (let y = 0; y < h; y++) raw[y * (w * 4 + 1)] = 0;
    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(w, 0);
    ihdr.writeUInt32BE(h, 4);
    ihdr[8] = 8;
    ihdr[9] = 6;
    const crc32 = (b: Buffer) => {
      let c = 0xffffffff;
      for (let i = 0; i < b.length; i++) {
        c ^= b[i]!;
        for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
      }
      return (c ^ 0xffffffff) >>> 0;
    };
    const chunk = (t: string, d: Buffer) => {
      const len = Buffer.alloc(4);
      len.writeUInt32BE(d.length, 0);
      const tb = Buffer.from(t, 'ascii');
      const crc = Buffer.alloc(4);
      crc.writeUInt32BE(crc32(Buffer.concat([tb, d])), 0);
      return Buffer.concat([len, tb, d, crc]);
    };
    const realPng = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', ihdr),
      chunk('tEXt', Buffer.from('Software\0LeakTest', 'latin1')),
      chunk('IDAT', zlib.deflateSync(raw)),
      chunk('IEND', Buffer.alloc(0)),
    ]);

    const pngDerivs = await generateSanitizedDerivatives(realPng, 'image/png');
    assert.equal(pngDerivs.card.width, 1200);
    assert.equal(pngDerivs.card.height, 600);
    assert.equal(pngDerivs.thumb.width, 400);
    assert.equal(pngDerivs.thumb.height, 200);
    assert.equal(pngDerivs.card.bytes.includes('LeakTest'), false);
    assert.deepEqual(extractImageDimensions(pngDerivs.thumb.bytes, 'image/png'), { width: 400, height: 200 });

    // Real 1600x800 JPEG + injected APP1 EXIF marker
    const jpgRaw = Buffer.alloc(w * h * 4, 210);
    const encJpg = Buffer.from(jpeg.encode({ data: jpgRaw, width: w, height: h }, 70).data);
    const app1Body = Buffer.from('Exif\0\0PrivateCameraSerial', 'latin1');
    const app1 = Buffer.concat([
      Buffer.from([0xff, 0xe1]),
      Buffer.from([(app1Body.length + 2) >> 8, (app1Body.length + 2) & 0xff]),
      app1Body,
    ]);
    const dirtyRealJpg = Buffer.concat([encJpg.subarray(0, 2), app1, encJpg.subarray(2)]);
    const jpgDerivs = await generateSanitizedDerivatives(dirtyRealJpg, 'image/jpeg');
    assert.equal(jpgDerivs.card.width, 1200);
    assert.equal(jpgDerivs.card.height, 600);
    assert.equal(jpgDerivs.thumb.width, 400);
    assert.equal(jpgDerivs.thumb.height, 200);
    assert.equal(jpgDerivs.card.bytes.includes('PrivateCameraSerial'), false);

    // Real 1600x800 WebP + injected EXIF & XMP metadata chunks
    const { default: encodeWebp, init: initWebpEnc } = await import('@jsquash/webp/encode.js');
    const { simd } = await import('wasm-feature-detect');
    const fs = await import('node:fs');
    const path = await import('node:path');
    const encWasm = fs.readFileSync(
      path.resolve(
        process.cwd(),
        'node_modules/@jsquash/webp',
        (await simd()) ? 'codec/enc/webp_enc_simd.wasm' : 'codec/enc/webp_enc.wasm'
      )
    );
    await (initWebpEnc as unknown as (mod: WebAssembly.Module) => Promise<unknown>)(
      new WebAssembly.Module(encWasm)
    );
    const webpPixels = new Uint8ClampedArray(w * h * 4);
    for (let i = 0; i < webpPixels.length; i += 4) {
      webpPixels[i] = 104;
      webpPixels[i + 1] = 74;
      webpPixels[i + 2] = 46;
      webpPixels[i + 3] = 255;
    }
    const cleanEncodedWebp = Buffer.from(
      await encodeWebp({ data: webpPixels, width: w, height: h, colorSpace: 'srgb' } as ImageData, {
        quality: 75,
      })
    );
    const makeWebpChunk = (fourCc: string, payload: Buffer) => {
      const hdr = Buffer.alloc(8);
      hdr.write(fourCc, 0, 4, 'ascii');
      hdr.writeUInt32LE(payload.length, 4);
      const pad = payload.length % 2 === 1 ? Buffer.from([0]) : Buffer.alloc(0);
      return Buffer.concat([hdr, payload, pad]);
    };
    const vp8xMeta = Buffer.alloc(10);
    vp8xMeta[0] = 0x0c; // EXIF + XMP flags
    vp8xMeta[4] = (w - 1) & 0xff;
    vp8xMeta[5] = ((w - 1) >> 8) & 0xff;
    vp8xMeta[6] = ((w - 1) >> 16) & 0xff;
    vp8xMeta[7] = (h - 1) & 0xff;
    vp8xMeta[8] = ((h - 1) >> 8) & 0xff;
    vp8xMeta[9] = ((h - 1) >> 16) & 0xff;
    const dirtyWebpBody = Buffer.concat([
      makeWebpChunk('VP8X', vp8xMeta),
      makeWebpChunk('EXIF', Buffer.from('WebpPrivateExifLocation', 'latin1')),
      makeWebpChunk('XMP ', Buffer.from('<xmp>WebpPrivateXmpAuthor</xmp>', 'latin1')),
      cleanEncodedWebp.subarray(12),
    ]);
    const dirtyRiffHdr = Buffer.alloc(12);
    dirtyRiffHdr.write('RIFF', 0, 4, 'ascii');
    dirtyRiffHdr.writeUInt32LE(4 + dirtyWebpBody.length, 4);
    dirtyRiffHdr.write('WEBP', 8, 4, 'ascii');
    const dirtyRealWebp = Buffer.concat([dirtyRiffHdr, dirtyWebpBody]);

    const webpDerivs = await generateSanitizedDerivatives(dirtyRealWebp, 'image/webp');
    assert.equal(webpDerivs.sourceWidth, 1600);
    assert.equal(webpDerivs.sourceHeight, 800);
    assert.equal(webpDerivs.card.width, 1200);
    assert.equal(webpDerivs.card.height, 600);
    assert.equal(webpDerivs.thumb.width, 400);
    assert.equal(webpDerivs.thumb.height, 200);
    assert.equal(webpDerivs.card.bytes.includes('WebpPrivateExifLocation'), false);
    assert.equal(webpDerivs.thumb.bytes.includes('WebpPrivateXmpAuthor'), false);
    assert.notDeepEqual(webpDerivs.card.bytes, dirtyRealWebp);
    assert.notDeepEqual(webpDerivs.thumb.bytes, webpDerivs.card.bytes);
    assert.deepEqual(extractImageDimensions(webpDerivs.card.bytes, 'image/webp'), {
      width: 1200,
      height: 600,
    });
    assert.deepEqual(extractImageDimensions(webpDerivs.thumb.bytes, 'image/webp'), {
      width: 400,
      height: 200,
    });

    // Small 600x300 WebP must still re-encode derivatives (never pass through raw original with metadata)
    const smallWebp = Buffer.from(
      await encodeWebp(
        {
          data: new Uint8ClampedArray(600 * 300 * 4).fill(180),
          width: 600,
          height: 300,
          colorSpace: 'srgb',
        } as ImageData,
        { quality: 75 }
      )
    );
    const smallWebpDerivs = await generateSanitizedDerivatives(smallWebp, 'image/webp');
    assert.equal(smallWebpDerivs.card.width, 600);
    assert.equal(smallWebpDerivs.card.height, 300);
    assert.equal(smallWebpDerivs.thumb.width, 400);
    assert.equal(smallWebpDerivs.thumb.height, 200);

    // Malformed WebP container / corrupt VP8 stream fails closed
    const badVp8Body = makeWebpChunk('VP8 ', Buffer.from([0xde, 0xad, 0xbe, 0xef, 0x00, 0x01, 0x02, 0x03, 0x04, 0x05]));
    const badRiffHdr = Buffer.alloc(12);
    badRiffHdr.write('RIFF', 0, 4, 'ascii');
    badRiffHdr.writeUInt32LE(4 + badVp8Body.length, 4);
    badRiffHdr.write('WEBP', 8, 4, 'ascii');
    await assert.rejects(() =>
      generateSanitizedDerivatives(Buffer.concat([badRiffHdr, badVp8Body]), 'image/webp')
    );

    // Oversized 5000x5000 WebP dimension bomb rejected fail-closed before pixel allocation
    const bombVp8x = Buffer.alloc(10);
    bombVp8x[4] = 4999 & 0xff;
    bombVp8x[5] = (4999 >> 8) & 0xff;
    bombVp8x[7] = 4999 & 0xff;
    bombVp8x[8] = (4999 >> 8) & 0xff;
    const bombWebpBody = Buffer.concat([makeWebpChunk('VP8X', bombVp8x), makeWebpChunk('VP8 ', Buffer.alloc(10))]);
    const bombRiffHdr = Buffer.alloc(12);
    bombRiffHdr.write('RIFF', 0, 4, 'ascii');
    bombRiffHdr.writeUInt32LE(4 + bombWebpBody.length, 4);
    bombRiffHdr.write('WEBP', 8, 4, 'ascii');
    await assert.rejects(
      () => generateSanitizedDerivatives(Buffer.concat([bombRiffHdr, bombWebpBody]), 'image/webp'),
      /exceed safe bounds/
    );

    // Oversized 5000x5000 PNG dimension bomb rejected fail-closed
    const bombIhdr = Buffer.alloc(13);
    bombIhdr.writeUInt32BE(5000, 0);
    bombIhdr.writeUInt32BE(5000, 4);
    bombIhdr[8] = 8;
    bombIhdr[9] = 6;
    const bombPng = Buffer.concat([
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      chunk('IHDR', bombIhdr),
      chunk('IEND', Buffer.alloc(0)),
    ]);
    await assert.rejects(() => generateSanitizedDerivatives(bombPng, 'image/png'), /exceed safe bounds/);
  });

  it('claims atomic Redis SET NX PX lock once and blocks replay attempts', async () => {
    const store = new Set<string>();
    const redisServer = net.createServer((socket) => {
      socket.on('data', (chunk) => {
        const lines = chunk.toString('utf8').split('\r\n');
        const key = lines[4] ?? '';
        if (store.has(key)) {
          socket.write('$-1\r\n');
        } else {
          store.add(key);
          socket.write('+OK\r\n');
        }
      });
    });
    await new Promise<void>((resolve) => redisServer.listen(0, '127.0.0.1', resolve));
    const port = (redisServer.address() as net.AddressInfo).port;
    const prevUrl = process.env.REDIS_URL;
    try {
      process.env.REDIS_URL = `redis://127.0.0.1:${port}`;
      assert.equal(await claimRedisKeyOnce('diu:mfa:totp:acc1:999', 120_000), true);
      assert.equal(await claimRedisKeyOnce('diu:mfa:totp:acc1:999', 120_000), false);
    } finally {
      redisServer.close();
      if (prevUrl === undefined) delete process.env.REDIS_URL;
      else process.env.REDIS_URL = prevUrl;
    }
  });

  it('caches OIDC JWKS, refreshes once on key rotation / unknown kid, rejects mismatched azp / future nbf, and consumes callback tx once', async () => {
    const k1 = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const k2 = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const jwk1 = { ...k1.publicKey.export({ format: 'jwk' }), kid: 'rot-key-1', use: 'sig', alg: 'RS256' };
    const jwk2 = { ...k2.publicKey.export({ format: 'jwk' }), kid: 'rot-key-2', use: 'sig', alg: 'RS256' };

    const signJwtWith = (priv: crypto.KeyObject, hdr: Record<string, unknown>, claims: Record<string, unknown>) => {
      const h = Buffer.from(JSON.stringify(hdr)).toString('base64url');
      const p = Buffer.from(JSON.stringify(claims)).toString('base64url');
      const s = crypto.sign('RSA-SHA256', Buffer.from(`${h}.${p}`, 'utf8'), priv).toString('base64url');
      return `${h}.${p}.${s}`;
    };

    const discovery = {
      issuer: 'https://sso.diu.edu.bd',
      authorization_endpoint: 'https://sso.diu.edu.bd/authorize',
      token_endpoint: 'https://sso.diu.edu.bd/token',
      jwks_uri: 'https://sso.diu.edu.bd/.well-known/jwks.json',
    };

    let jwksFetchCount = 0;
    let activeKeys = [jwk1];
    const origFetch = globalThis.fetch;
    clearOidcJwksCache();
    clearConsumedOidcTxMemoryForTests();

    try {
      globalThis.fetch = (async (input: string | URL | Request) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        if (url === discovery.jwks_uri) {
          jwksFetchCount += 1;
          return new Response(JSON.stringify({ keys: activeKeys }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        throw new Error(`Unexpected fetch URL in OIDC test: ${url}`);
      }) as typeof fetch;

      const nowSec = Math.floor(Date.now() / 1000);
      const tokenK1 = signJwtWith(
        k1.privateKey,
        { alg: 'RS256', kid: 'rot-key-1', typ: 'JWT' },
        { iss: discovery.issuer, sub: 'u1', aud: 'diu-client', nonce: 'n1', exp: nowSec + 300, iat: nowSec }
      );
      await verifyOidcIdToken({ idToken: tokenK1, discovery, clientId: 'diu-client', expectedNonce: 'n1' });
      assert.equal(jwksFetchCount, 1);

      // Second call uses cached JWKS without hitting network
      await verifyOidcIdToken({ idToken: tokenK1, discovery, clientId: 'diu-client', expectedNonce: 'n1' });
      assert.equal(jwksFetchCount, 1);

      // IdP rotates to rot-key-2 while cache holds rot-key-1; unknown kid triggers one cache-bypass refresh
      activeKeys = [jwk1, jwk2];
      const tokenK2 = signJwtWith(
        k2.privateKey,
        { alg: 'RS256', kid: 'rot-key-2', typ: 'JWT' },
        { iss: discovery.issuer, sub: 'u2', aud: 'diu-client', nonce: 'n2', exp: nowSec + 300, iat: nowSec }
      );
      const verifiedK2 = await verifyOidcIdToken({
        idToken: tokenK2,
        discovery,
        clientId: 'diu-client',
        expectedNonce: 'n2',
      });
      assert.equal(verifiedK2.sub, 'u2');
      assert.equal(jwksFetchCount, 2);

      // Truly unknown kid still fails closed
      const rogueToken = signJwtWith(
        k2.privateKey,
        { alg: 'RS256', kid: 'rogue-unknown-kid', typ: 'JWT' },
        { iss: discovery.issuer, sub: 'u2', aud: 'diu-client', nonce: 'n2', exp: nowSec + 300 }
      );
      await assert.rejects(
        () => verifyOidcIdToken({ idToken: rogueToken, discovery, clientId: 'diu-client', expectedNonce: 'n2' }),
        /signature verification failed/
      );

      // Mismatched azp rejected even with matching single-string aud; multi-aud without azp rejected; future nbf/iat rejected
      const badAzpToken = signJwtWith(
        k2.privateKey,
        { alg: 'RS256', kid: 'rot-key-2' },
        { iss: discovery.issuer, sub: 'u2', aud: 'diu-client', azp: 'other-client', nonce: 'n2', exp: nowSec + 300 }
      );
      await assert.rejects(
        () =>
          verifyOidcIdToken({
            idToken: badAzpToken,
            discovery,
            clientId: 'diu-client',
            expectedNonce: 'n2',
            jwksOverride: { keys: [jwk2 as unknown as { kty: string }] },
          }),
        /audience mismatch/
      );

      const multiAudNoAzp = signJwtWith(
        k2.privateKey,
        { alg: 'RS256', kid: 'rot-key-2' },
        { iss: discovery.issuer, sub: 'u2', aud: ['diu-client', 'second-aud'], nonce: 'n2', exp: nowSec + 300 }
      );
      await assert.rejects(
        () =>
          verifyOidcIdToken({
            idToken: multiAudNoAzp,
            discovery,
            clientId: 'diu-client',
            expectedNonce: 'n2',
            jwksOverride: { keys: [jwk2 as unknown as { kty: string }] },
          }),
        /audience mismatch/
      );

      const futureNbfToken = signJwtWith(
        k2.privateKey,
        { alg: 'RS256', kid: 'rot-key-2' },
        { iss: discovery.issuer, sub: 'u2', aud: 'diu-client', nonce: 'n2', nbf: nowSec + 300, exp: nowSec + 600 }
      );
      await assert.rejects(
        () =>
          verifyOidcIdToken({
            idToken: futureNbfToken,
            discovery,
            clientId: 'diu-client',
            expectedNonce: 'n2',
            jwksOverride: { keys: [jwk2 as unknown as { kty: string }] },
          }),
        /not valid yet/
      );

      // One-time callback tx consumption rejects exact state+nonce replay
      assert.equal(await consumeOidcTransactionOnce({ state: 'st-once', nonce: 'nn-once', exp: Date.now() + 60_000 }), true);
      assert.equal(await consumeOidcTransactionOnce({ state: 'st-once', nonce: 'nn-once', exp: Date.now() + 60_000 }), false);

      // F-04: In production mode, OIDC transaction replay protection MUST fail closed (503) if Redis is unavailable/disabled
      const prevNodeEnv = process.env.NODE_ENV;
      const prevRateBackend = process.env.RATE_LIMIT_BACKEND;
      const prevRedisUrl = process.env.REDIS_URL;
      const prevSessSecret = process.env.SESSION_SECRET;
      const prevCsrfSecret = process.env.CSRF_SECRET;
      try {
        (process.env as Record<string, string | undefined>).NODE_ENV = 'production';
        process.env.RATE_LIMIT_BACKEND = 'memory';
        delete process.env.REDIS_URL;
        process.env.SESSION_SECRET = 'test-prod-session-secret-minimum-32-chars-01';
        process.env.CSRF_SECRET = 'test-prod-csrf-secret-minimum-32-chars-02';
        await assert.rejects(
          () => consumeOidcTransactionOnce({ state: 'st-prod', nonce: 'nn-prod', exp: Date.now() + 60_000 }),
          (err: unknown) => err instanceof Error && err.message.includes('requires Redis in production')
        );
      } finally {
        if (prevNodeEnv === undefined) delete (process.env as Record<string, string | undefined>).NODE_ENV;
        else (process.env as Record<string, string | undefined>).NODE_ENV = prevNodeEnv;
        if (prevRateBackend === undefined) delete process.env.RATE_LIMIT_BACKEND;
        else process.env.RATE_LIMIT_BACKEND = prevRateBackend;
        if (prevRedisUrl === undefined) delete process.env.REDIS_URL;
        else process.env.REDIS_URL = prevRedisUrl;
        if (prevSessSecret === undefined) delete process.env.SESSION_SECRET;
        else process.env.SESSION_SECRET = prevSessSecret;
        if (prevCsrfSecret === undefined) delete process.env.CSRF_SECRET;
        else process.env.CSRF_SECRET = prevCsrfSecret;
      }
    } finally {
      globalThis.fetch = origFetch;
      clearOidcJwksCache();
      clearConsumedOidcTxMemoryForTests();
    }
  });

  it('peels right-to-left proxy hops, validates TRUSTED_PROXY_CIDRS, and rejects spoofed/malformed XFF chains (F-01)', () => {
    const envKeys = ['TRUSTED_PROXY', 'TRUSTED_PROXY_HOPS', 'TRUSTED_PROXY_HEADER', 'TRUSTED_PROXY_CIDRS'] as const;
    const prev = Object.fromEntries(envKeys.map((k) => [k, process.env[k]]));

    try {
      // Unconfigured proxy: ignore all XFF / x-real-ip headers cleanly
      delete process.env.TRUSTED_PROXY;
      assert.equal(
        extractClientIp(
          new NextRequest(new URL('http://localhost:3000/api/v1/auth/login'), {
            headers: { 'x-forwarded-for': '8.8.8.8, 1.1.1.1', 'x-real-ip': '9.9.9.9' },
          })
        ),
        'direct_unattributed'
      );

      // Single-hop trusted proxy peels rightmost valid IP, ignoring leftmost spoofed IP
      process.env.TRUSTED_PROXY = 'true';
      process.env.TRUSTED_PROXY_HOPS = '1';
      process.env.TRUSTED_PROXY_HEADER = 'x-forwarded-for';
      delete process.env.TRUSTED_PROXY_CIDRS;
      assert.equal(
        extractClientIp(
          new NextRequest(new URL('http://localhost:3000/api/v1/auth/login'), {
            headers: { 'x-forwarded-for': '203.0.113.1, 198.51.100.77' },
          })
        ),
        '198.51.100.77'
      );

      // Two-hop trusted proxy peels 2 hops from the right; handles IPv6 bracket+port normalization
      process.env.TRUSTED_PROXY_HOPS = '2';
      assert.equal(
        extractClientIp(
          new NextRequest(new URL('http://localhost:3000/api/v1/auth/login'), {
            headers: { 'x-forwarded-for': 'garbage_host, [2001:db8::42]:443, ::ffff:10.10.1.8' },
          })
        ),
        '2001:db8::42'
      );

      // TRUSTED_PROXY_CIDRS fails closed if immediate TCP peer IP is missing or outside allowed CIDR
      process.env.TRUSTED_PROXY_HOPS = '1';
      process.env.TRUSTED_PROXY_CIDRS = '10.0.0.0/8,172.16.0.0/12';
      const untrustedPeerReq = new NextRequest(new URL('http://localhost:3000/api/v1/auth/login'), {
        headers: { 'x-forwarded-for': '203.0.113.55' },
      });
      Object.assign(untrustedPeerReq, { ip: '198.51.100.250' });
      assert.equal(extractClientIp(untrustedPeerReq), '198.51.100.250');

      const trustedPeerReq = new NextRequest(new URL('http://localhost:3000/api/v1/auth/login'), {
        headers: { 'x-forwarded-for': '203.0.113.55' },
      });
      Object.assign(trustedPeerReq, { ip: '10.24.0.9' });
      assert.equal(extractClientIp(trustedPeerReq), '203.0.113.55');
    } finally {
      for (const [k, v] of Object.entries(prev)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });

  it('rejects malformed PNG/JPEG/WebP corpus and survives 250-input deterministic fuzz campaign within memory/time bounds (F-02)', async () => {
    // 1. Deterministic malformed corpus (truncated, missing IEND, non-IHDR first, 5000px bomb, size header lie)
    const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const validPngTiny = Buffer.from(
      '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415408d763f8ffff3f0005fe02fea73581840000000049454e44ae426082',
      'hex'
    );
    const badChunkLenPng = Buffer.concat([pngSig, Buffer.from('0fffffff49484452', 'hex'), Buffer.alloc(40)]);
    const textBeforeIhdrPng = Buffer.concat([
      pngSig,
      Buffer.from('00000002744558746162', 'hex'),
      Buffer.alloc(4),
      validPngTiny.subarray(8),
    ]);
    const bomb5000Png = Buffer.from(validPngTiny);
    bomb5000Png.writeUInt32BE(5000, 16);

    const malformedCorpus: Array<{ label: string; buf: Buffer; mime: 'image/png' | 'image/jpeg' | 'image/webp' }> = [
      { label: 'empty PNG', buf: Buffer.alloc(0), mime: 'image/png' },
      { label: 'truncated PNG', buf: validPngTiny.subarray(0, 20), mime: 'image/png' },
      { label: 'huge chunk length PNG', buf: badChunkLenPng, mime: 'image/png' },
      { label: 'non-IHDR first chunk PNG', buf: textBeforeIhdrPng, mime: 'image/png' },
      { label: '5000px IHDR bomb PNG', buf: bomb5000Png, mime: 'image/png' },
      { label: 'corrupt JPEG SOI only', buf: Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]), mime: 'image/jpeg' },
      { label: 'truncated WEBP RIFF', buf: Buffer.from('52494646100000005745425056503820', 'hex'), mime: 'image/webp' },
    ];

    for (const sample of malformedCorpus) {
      await assert.rejects(
        () => generateSanitizedDerivatives(sample.buf, sample.mime),
        Error,
        `Malformed corpus should reject: ${sample.label}`
      );
    }

    // 2. Also verify WASM PNG pipeline handles valid PNG resizing + strips tEXt cleanly
    const pngRes = await generateSanitizedDerivatives(validPngTiny, 'image/png');
    assert.equal(pngRes.sourceWidth, 1);
    assert.equal(pngRes.sourceHeight, 1);
    assert.equal(pngRes.card.bytes.subarray(0, 8).equals(pngSig), true);

    // 3. Seeded deterministic PRNG fuzz campaign: 250 mutated payloads across PNG/JPEG/WebP
    const baseJpeg = Buffer.from(
      jpeg.encode({ data: Buffer.from([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 255, 255, 255, 255, 255, 255]), width: 2, height: 2 }, 70).data
    );
    const seedWebp = await generateSanitizedDerivatives(validPngTiny, 'image/png');
    const seeds: Array<{ buf: Buffer; mime: 'image/png' | 'image/jpeg' | 'image/webp' }> = [
      { buf: seedWebp.card.bytes, mime: 'image/png' },
      { buf: baseJpeg, mime: 'image/jpeg' },
      {
        buf: Buffer.from('52494646240000005745425056503820180000003001009d012a0100010002003425a400037000feffff0000', 'hex'),
        mime: 'image/webp',
      },
    ];

    let state = 0x5f3759df;
    const nextRand = () => {
      state = (state ^ (state << 13)) >>> 0;
      state = (state ^ (state >>> 17)) >>> 0;
      state = (state ^ (state << 5)) >>> 0;
      return state;
    };

    const startRss = process.memoryUsage().rss;
    const t0 = Date.now();
    let handledCount = 0;
    let rejectedCount = 0;

    for (let i = 0; i < 250; i++) {
      const base = seeds[i % seeds.length]!;
      const mutated = Buffer.from(base.buf);
      const mutations = 1 + (nextRand() % 4);
      for (let m = 0; m < mutations; m++) {
        const idx = nextRand() % mutated.length;
        mutated[idx] = nextRand() & 0xff;
      }
      const sliced = i % 7 === 0 ? mutated.subarray(0, Math.max(1, nextRand() % mutated.length)) : mutated;
      try {
        await generateSanitizedDerivatives(sliced, base.mime);
        handledCount++;
      } catch (err) {
        assert.ok(err instanceof Error);
        rejectedCount++;
      }
    }

    const elapsedMs = Date.now() - t0;
    const rssDeltaMb = (process.memoryUsage().rss - startRss) / (1024 * 1024);
    assert.equal(handledCount + rejectedCount, 250);
    assert.ok(elapsedMs < 20_000, `250-input image fuzz took too long: ${elapsedMs}ms`);
    assert.ok(rssDeltaMb < 384, `250-input image fuzz RSS delta too high: ${rssDeltaMb.toFixed(1)}MB`);
    console.info(
      `[fuzz-image-processor] seed=0x5f3759df iterations=250 passed=${handledCount} rejected=${rejectedCount} elapsedMs=${elapsedMs} rssDeltaMb=${rssDeltaMb.toFixed(2)}`
    );
  });
});
