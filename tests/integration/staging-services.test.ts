import crypto from 'node:crypto';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { checkRateLimitDistributed } from '../../src/lib/rate-limit';
import { sendSmtpMail } from '../../src/lib/integrations/smtp';
import {
  deletePrivateObject,
  ensureS3PrivateBuckets,
  getPrivateObject,
  putPrivateObject,
} from '../../src/lib/integrations/storage';
import { scanBufferWithClamAv } from '../../src/lib/integrations/clamav';
import { processAndStripImageMetadata } from '../../src/lib/integrations/image-processor';
import { verifyDatabaseConnection, getDb, resetTestDatabase } from '../../src/lib/db';

const LIVE_STAGING = process.env.STAGING_SERVICES_LIVE === 'true';

describe(
  'Live Docker Staging External Services (PostgreSQL 16, Redis 7, SeaweedFS S3, Mailpit SMTP, ClamAV)',
  { skip: !LIVE_STAGING },
  () => {
    it('verifies live PostgreSQL 16.x connection and seeded catalog', async () => {
      await resetTestDatabase();
      const conn = await verifyDatabaseConnection();
      assert.equal(conn.engine, 'postgresql');
      const db = getDb();
      const shopCount = await db.shop.count();
      assert.ok(shopCount >= 2);
    });

    it('enforces distributed rate limiting against live Redis 7 container', async () => {
      const uniqueIp = `198.51.100.${Math.floor(Math.random() * 200) + 10}`;
      const makeReq = () =>
        new NextRequest(new URL('http://127.0.0.1:3000/api/v1/auth/login'), {
          headers: { 'x-enforce-rate-limit': 'true', 'x-real-ip': uniqueIp },
        });

      const prevMax = process.env.RATE_LIMIT_AUTH_RPM;
      process.env.RATE_LIMIT_AUTH_RPM = '3';
      try {
        await checkRateLimitDistributed(makeReq(), 'auth');
        await checkRateLimitDistributed(makeReq(), 'auth');
        await checkRateLimitDistributed(makeReq(), 'auth');
        await assert.rejects(() => checkRateLimitDistributed(makeReq(), 'auth'), /Too many requests/);
      } finally {
        if (prevMax === undefined) delete process.env.RATE_LIMIT_AUTH_RPM;
        else process.env.RATE_LIMIT_AUTH_RPM = prevMax;
      }
    });

    it('delivers email through live Mailpit SMTP (1025) and confirms receipt via Mailpit API (8025)', async () => {
      const marker = `staging-mail-${crypto.randomUUID()}`;
      const sendRes = await sendSmtpMail({
        to: 'staging.verify@diu.edu.bd',
        subject: `DIU Staging Check ${marker}`,
        text: `Live SMTP staging verification token marker=${marker}`,
      });
      assert.equal(sendRes.accepted, true);

      const listRes = await fetch('http://127.0.0.1:8025/api/v1/messages');
      assert.equal(listRes.status, 200);
      const listJson = (await listRes.json()) as {
        messages: Array<{ Subject: string }>;
      };
      assert.ok(
        listJson.messages.some((m) => m.Subject.includes(marker)),
        'Expected Mailpit API to list delivered message'
      );
    });

    it('uploads, retrieves, strips EXIF, and deletes private S3 objects on live SeaweedFS S3 (9000)', async () => {
      await ensureS3PrivateBuckets();

      // Build PNG with tEXt metadata leak, strip EXIF/ancillary chunks, upload & verify roundtrip
      const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      const ihdr = Buffer.from('0000000d4948445200000001000000010802000000907753de', 'hex');
      const textPayload = Buffer.from('Author\0STAGING_EXIF_SECRET', 'latin1');
      const textChunk = Buffer.alloc(12 + textPayload.length);
      textChunk.writeUInt32BE(textPayload.length, 0);
      textChunk.write('tEXt', 4, 4, 'ascii');
      textPayload.copy(textChunk, 8);
      const iend = Buffer.from('0000000049454e44ae426082', 'hex');

      const rawPng = Buffer.concat([sig, ihdr, textChunk, iend]);
      const qKey = `quarantine/staging-test/${crypto.randomUUID()}.png`;
      await putPrivateObject('quarantine', qKey, rawPng, 'image/png');

      const downloaded = await getPrivateObject('quarantine', qKey);
      assert.ok(downloaded && downloaded.equals(rawPng));

      const stripped = processAndStripImageMetadata(downloaded, 'image/png');
      assert.equal(stripped.bytes.includes('STAGING_EXIF_SECRET'), false);

      const aKey = `approved/staging-test/${crypto.randomUUID()}.png`;
      await putPrivateObject('approved', aKey, stripped.bytes, 'image/png');
      const approvedBytes = await getPrivateObject('approved', aKey);
      assert.ok(approvedBytes && approvedBytes.equals(stripped.bytes));

      await deletePrivateObject('quarantine', qKey);
      await deletePrivateObject('approved', aKey);
      assert.equal(await getPrivateObject('quarantine', qKey), null);
    });

    it('scans clean PNG and rejects EICAR payload via live ClamAV daemon (3310)', async () => {
      const tinyPng = Buffer.from(
        '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415408d763f8ffff3f0005fe02fea73581840000000049454e44ae426082',
        'hex'
      );
      const cleanRes = await scanBufferWithClamAv(tinyPng);
      assert.equal(cleanRes.clean, true);

      const eicar = Buffer.from(
        'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*',
        'ascii'
      );
      const infectedRes = await scanBufferWithClamAv(eicar);
      assert.equal(infectedRes.clean, false);
      assert.match(infectedRes.signature ?? '', /Eicar/i);
    });
  }
);
