import assert from 'node:assert/strict';
import crypto from 'node:crypto';

const baseUrl = process.env.SMOKE_BASE_URL ?? 'http://127.0.0.1:3000';
const expectedDatabase = process.env.SMOKE_EXPECT_DB ?? 'postgresql';
const expectedRateLimit = process.env.SMOKE_EXPECT_RATE_LIMIT ?? 'redis';
const expectAdminMfaPass = process.env.SMOKE_EXPECT_ADMIN_MFA === 'pass';
const expectAdminMfaFailClosed = process.env.SMOKE_EXPECT_ADMIN_MFA === 'fail_closed';
const devPassword = process.env.SEED_DEV_PASSWORD ?? 'DiuMarket@2026!';

function extractCookies(res) {
  const setCookies =
    typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : [];
  return setCookies.map((header) => header.split(';')[0]).join('; ');
}

async function run() {
  const healthRes = await fetch(`${baseUrl}/api/v1/health`);
  assert.equal(healthRes.status, 200, 'Health endpoint should return 200');
  const health = await healthRes.json();
  assert.equal(health.data.status, 'ok');
  assert.equal(health.data.database, expectedDatabase);
  assert.equal(health.data.rateLimitBackend, expectedRateLimit);

  const productsRes = await fetch(`${baseUrl}/api/v1/products`);
  assert.equal(productsRes.status, 200, 'Public products catalog must succeed');
  const products = await productsRes.json();
  assert.ok(Array.isArray(products.data) && products.data.length > 0, 'Seeded products must exist');

  const shopsRes = await fetch(`${baseUrl}/api/v1/shops`);
  assert.equal(shopsRes.status, 200, 'Public shops catalog must succeed');
  const shops = await shopsRes.json();
  assert.ok(Array.isArray(shops.data) && shops.data.length > 0, 'Seeded shops must exist');

  const unauthAdminRes = await fetch(`${baseUrl}/api/v1/admin/eligibility/cases`);
  assert.equal(unauthAdminRes.status, 401, 'Unauthenticated admin access must return 401');

  const studentLoginRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: baseUrl },
    body: JSON.stringify({ email: 'rafiq.cse@diu.edu.bd', password: devPassword, clientType: 'BROWSER' }),
  });
  assert.equal(studentLoginRes.status, 200, 'Seeded student login must succeed');
  const studentCookie = extractCookies(studentLoginRes);
  const studentLogin = await studentLoginRes.json();
  assert.ok(studentCookie.includes('diu_session=') || studentCookie.includes('__Host-diu-session='));
  assert.ok(studentLogin.data.csrfToken);

  const meRes = await fetch(`${baseUrl}/api/v1/me`, { headers: { cookie: studentCookie } });
  assert.equal(meRes.status, 200, 'Authenticated student /me must succeed');

  const studentAdminRes = await fetch(`${baseUrl}/api/v1/admin/eligibility/cases`, {
    headers: { cookie: studentCookie },
  });
  assert.equal(studentAdminRes.status, 403, 'Non-admin student must be blocked (403)');

  const myShopsRes = await fetch(`${baseUrl}/api/v1/me/shops`, { headers: { cookie: studentCookie } });
  assert.equal(myShopsRes.status, 200, 'Authenticated student /me/shops must succeed');
  const myShops = await myShopsRes.json();
  const ownedShopId = myShops.data[0]?.id;
  assert.ok(ownedShopId, 'Seeded student must manage at least one shop');

  const intentPayload = {
    shopId: ownedShopId,
    fileName: 'smoke.png',
    contentType: 'image/png',
    sizeBytes: 128,
  };

  const csrfRejectedRes = await fetch(`${baseUrl}/api/v1/media/upload-intents`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      cookie: studentCookie,
      origin: baseUrl,
      'idempotency-key': crypto.randomUUID(),
    },
    body: JSON.stringify(intentPayload),
  });
  assert.equal(csrfRejectedRes.status, 403, 'Mutation without X-CSRF-Token must fail closed (403)');

  const mediaIntentRes = await fetch(`${baseUrl}/api/v1/media/upload-intents`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      cookie: studentCookie,
      origin: baseUrl,
      'x-csrf-token': studentLogin.data.csrfToken,
      'idempotency-key': crypto.randomUUID(),
    },
    body: JSON.stringify(intentPayload),
  });
  assert.equal(mediaIntentRes.status, 201, 'Authenticated media upload-intent with CSRF must succeed');

  const adminNoMfaRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', origin: baseUrl },
    body: JSON.stringify({ email: 'admin.demo@diu.edu.bd', password: devPassword, clientType: 'BROWSER' }),
  });
  assert.equal(adminNoMfaRes.status, 403, 'Admin login without totpCode must be rejected (403)');

  if (expectAdminMfaPass) {
    const adminLoginRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: baseUrl },
      body: JSON.stringify({
        email: 'admin.demo@diu.edu.bd',
        password: devPassword,
        totpCode: '123456',
        clientType: 'BROWSER',
      }),
    });
    assert.equal(adminLoginRes.status, 200, 'Admin loopback MFA login should succeed in staging verification');
    const adminCookie = extractCookies(adminLoginRes);
    const adminCasesRes = await fetch(`${baseUrl}/api/v1/admin/eligibility/cases`, {
      headers: { cookie: adminCookie },
    });
    assert.equal(adminCasesRes.status, 200, 'Authenticated admin must access eligibility cases');
  } else if (expectAdminMfaFailClosed) {
    const adminStubRes = await fetch(`${baseUrl}/api/v1/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: baseUrl },
      body: JSON.stringify({
        email: 'admin.demo@diu.edu.bd',
        password: devPassword,
        totpCode: '123456',
        clientType: 'BROWSER',
      }),
    });
    assert.equal(
      adminStubRes.status,
      403,
      'Non-loopback APP_URL must reject dev MFA stub even when ALLOW_DEV_MFA_STUB=true'
    );
  }

  console.log(
    JSON.stringify({
      smokeCheck: 'PASS',
      baseUrl,
      database: health.data.database,
      rateLimitBackend: health.data.rateLimitBackend,
      productsCount: products.data.length,
      shopsCount: shops.data.length,
      adminMfaMode: expectAdminMfaPass
        ? 'loopback_pass'
        : expectAdminMfaFailClosed
          ? 'non_loopback_fail_closed'
          : 'no_mfa_403_only',
    })
  );
}

run().catch((err) => {
  console.error('Container HTTP smoke check failed:', err);
  process.exit(1);
});
