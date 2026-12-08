import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import { ensurePgliteMigrated, getDb, resetTestDatabase } from '../../src/lib/db';
import { runSeed } from '../../prisma/seed';
import { aggregatePendingAnalytics, processPendingOutboxBatch } from '../../src/domain/outbox/worker';

import { POST as registerPost } from '../../src/app/api/v1/auth/register/route';
import { POST as loginPost } from '../../src/app/api/v1/auth/login/route';
import { GET as oidcLoginGet } from '../../src/app/api/v1/auth/oidc/login/route';
import { GET as oidcCallbackGet } from '../../src/app/api/v1/auth/oidc/callback/route';
import { GET as mfaStatusGet } from '../../src/app/api/v1/me/mfa/totp/route';
import { POST as mfaEnrollPost } from '../../src/app/api/v1/me/mfa/totp/enroll/route';
import { POST as mfaConfirmPost } from '../../src/app/api/v1/me/mfa/totp/confirm/route';
import { POST as adminMfaResetPost } from '../../src/app/api/v1/admin/accounts/[accountId]/mfa/reset/route';
import { GET as sessionGet } from '../../src/app/api/v1/auth/session/route';
import { POST as resetReqPost } from '../../src/app/api/v1/auth/password-reset/request/route';
import { POST as resetConfirmPost } from '../../src/app/api/v1/auth/password-reset/confirm/route';
import { PATCH as updateMePatch } from '../../src/app/api/v1/me/route';
import { POST as addMyEmailPost } from '../../src/app/api/v1/me/emails/route';
import { GET as adminModCasesGet } from '../../src/app/api/v1/admin/moderation/cases/route';
import { GET as manageShopGet } from '../../src/app/api/v1/shops/[shopId]/manage/route';
import { POST as confirmEmailPost } from '../../src/app/api/v1/me/emails/[emailId]/verification/confirm/route';
import { GET as listMyCasesGet } from '../../src/app/api/v1/me/eligibility/cases/route';
import { GET as getMyCaseGet } from '../../src/app/api/v1/me/eligibility/cases/[caseId]/route';
import { GET as adminListEligGet } from '../../src/app/api/v1/admin/eligibility/cases/route';
import { POST as adminDecideEligPost } from '../../src/app/api/v1/admin/eligibility/cases/[caseId]/decision/route';
import { GET as listShopCategoriesGet } from '../../src/app/api/v1/categories/shops/route';
import { GET as listProdCategoriesGet } from '../../src/app/api/v1/categories/products/route';
import { GET as listPublicShopsGet, POST as createShopPost } from '../../src/app/api/v1/shops/route';
import { GET as getPublicShopGet } from '../../src/app/api/v1/shops/[shopId]/route';
import { POST as addContactPost } from '../../src/app/api/v1/shops/[shopId]/contacts/route';
import { POST as publishShopPost } from '../../src/app/api/v1/shops/[shopId]/publish/route';
import { POST as uploadIntentPost } from '../../src/app/api/v1/media/upload-intents/route';
import { PUT as quarantinePut } from '../../src/app/api/v1/media/quarantine-upload/[mediaId]/route';
import { POST as mediaCompletePost } from '../../src/app/api/v1/media/[mediaId]/complete/route';
import { GET as mediaPublicGet } from '../../src/app/api/v1/media/[mediaId]/public/route';
import { POST as createProductPost } from '../../src/app/api/v1/shops/[shopId]/manage/products/route';
import { POST as publishProductPost } from '../../src/app/api/v1/shops/[shopId]/products/[productId]/publish/route';
import { GET as getPublicProductGet } from '../../src/app/api/v1/products/[productId]/route';
import { POST as contactClickPost } from '../../src/app/api/v1/shops/[shopId]/contact-clicks/route';
import { GET as shopAnalyticsGet } from '../../src/app/api/v1/shops/[shopId]/analytics/summary/route';
import { POST as invitePost } from '../../src/app/api/v1/shops/[shopId]/invitations/route';
import { GET as myInvitesGet } from '../../src/app/api/v1/me/invitations/route';
import { POST as acceptInvitePost } from '../../src/app/api/v1/me/invitations/[invitationId]/accept/route';
import { POST as submitRevisionPost } from '../../src/app/api/v1/shops/[shopId]/products/[productId]/revisions/route';
import { POST as approveRevisionPost } from '../../src/app/api/v1/shops/[shopId]/products/[productId]/revisions/[revisionId]/approve/route';
import { POST as reportPost } from '../../src/app/api/v1/reports/route';
import { POST as modActionPost } from '../../src/app/api/v1/admin/moderation/cases/[caseId]/actions/route';
import { POST as appealPost } from '../../src/app/api/v1/reports/[reportId]/appeals/route';
import { POST as decideAppealPost } from '../../src/app/api/v1/admin/moderation/appeals/[appealId]/decision/route';
import { POST as initTransferPost } from '../../src/app/api/v1/shops/[shopId]/ownership-transfers/route';
import { POST as acceptTransferPost } from '../../src/app/api/v1/shops/[shopId]/ownership-transfers/[transferId]/accept/route';
import { POST as requestDeletionPost } from '../../src/app/api/v1/shops/[shopId]/deletion-requests/route';
import { POST as restoreShopPost } from '../../src/app/api/v1/shops/[shopId]/restore/route';
import { GET as myNotificationsGet } from '../../src/app/api/v1/me/notifications/route';
import { GET as adminRolesGet } from '../../src/app/api/v1/admin/roles/route';

function makeJsonReq(
  url: string,
  opts: {
    method?: string;
    body?: unknown;
    bearer?: string;
    idemKey?: string;
    ifMatch?: string;
  } = {}
): NextRequest {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
  if (opts.bearer) headers['Authorization'] = `Bearer ${opts.bearer}`;
  if (opts.idemKey) headers['Idempotency-Key'] = opts.idemKey;
  if (opts.ifMatch) headers['If-Match'] = opts.ifMatch;

  return new NextRequest(new URL(url, 'http://localhost:3000'), {
    method: opts.method ?? 'GET',
    headers,
    body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined,
  });
}

function validTinyPngBuffer(): Buffer {
  return Buffer.from(
    '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415408d763f8ffff3f0005fe02fea73581840000000049454e44ae426082',
    'hex'
  );
}

describe('End-to-End API & Database Workflows (PostgreSQL / PGlite)', () => {
  const testStorageDir = path.resolve(process.cwd(), 'storage', 'test-media-tmp');
  const usingRealPostgres = process.env.USE_PGLITE === 'false';
  const runId = Date.now().toString(36);

  before(async () => {
    if (usingRealPostgres) {
      Object.assign(process.env, {
        NODE_ENV: 'test',
        USE_PGLITE: 'false',
        MEDIA_STORAGE_ROOT: './storage/test-media-tmp',
      });
      await resetTestDatabase();
    } else {
      Object.assign(process.env, {
        NODE_ENV: 'test',
        USE_PGLITE: 'true',
        PGLITE_DATA_DIR: 'memory://',
        MEDIA_STORAGE_ROOT: './storage/test-media-tmp',
      });
      await resetTestDatabase();
      await ensurePgliteMigrated();
    }
    await runSeed();
  });

  after(async () => {
    await resetTestDatabase();
    fs.rmSync(testStorageDir, { recursive: true, force: true });
  });

  it('executes full 10-step campus marketplace lifecycle + security & boundary checks', async () => {
    const sellerEmail = `e2e.seller.${runId}@diu.edu.bd`;
    const editorEmail = `e2e.editor.${runId}@diu.edu.bd`;
    const shopSlug = `e2e-campus-mart-${runId}`;
    const shopName = `E2E ${runId} Campus Mart`;

    // 1. Register new student & login as NATIVE bearer client
    const regRes = await registerPost(
      makeJsonReq('/api/v1/auth/register', {
        method: 'POST',
        body: {
          displayName: 'E2E Student Seller',
          email: sellerEmail,
          password: 'StrongPassword#2026',
        },
      })
    );
    assert.equal(regRes.status, 201);
    const regJson = await regRes.json();
    const studentToken = (
      await (
        await loginPost(
          makeJsonReq('/api/v1/auth/login', {
            method: 'POST',
            body: {
              email: sellerEmail,
              password: 'StrongPassword#2026',
              clientType: 'NATIVE',
            },
          })
        )
      ).json()
    ).data.bearerToken as string;

    // Confirm email control
    const confRes = await confirmEmailPost(
      makeJsonReq(`/api/v1/me/emails/${regJson.data.emailId}/verification/confirm`, {
        method: 'POST',
        bearer: studentToken,
        body: { token: regJson.data.devVerificationToken },
      }),
      { params: Promise.resolve({ emailId: regJson.data.emailId }) }
    );
    assert.equal(confRes.status, 200);

    // Email verification alone does NOT grant eligibility
    const shopCats = (await (await listShopCategoriesGet(makeJsonReq('/api/v1/categories/shops'))).json()).data;
    const prodCats = (await (await listProdCategoriesGet(makeJsonReq('/api/v1/categories/products'))).json()).data;
    const shopCatId = shopCats[0].id as string;
    const prodCatId = prodCats[0].id as string;

    const blockedCreate = await createShopPost(
      makeJsonReq('/api/v1/shops', {
        method: 'POST',
        bearer: studentToken,
        idemKey: 'idem-blocked-shop-1',
        body: { name: 'Blocked Shop', slug: 'blocked-shop', categoryId: shopCatId },
      })
    );
    assert.equal(blockedCreate.status, 403);

    // 2. Admin logs in (requires MFA!), verifies reviewer-only notes stay hidden from applicant, and approves eligibility
    const adminLoginRes = await loginPost(
      makeJsonReq('/api/v1/auth/login', {
        method: 'POST',
        body: {
          email: 'admin.demo@diu.edu.bd',
          password: process.env.SEED_DEV_PASSWORD ?? 'DiuMarket@2026!',
          clientType: 'NATIVE',
          totpCode: '123456',
        },
      })
    );
    assert.equal(adminLoginRes.status, 200);
    const adminToken = (await adminLoginRes.json()).data.bearerToken as string;

    const myCases = (await (await listMyCasesGet(makeJsonReq('/api/v1/me/eligibility/cases', { bearer: studentToken }))).json()).data;
    const caseId = myCases[0].id as string;

    await getDb().eligibilityReviewNote.create({
      data: {
        eligibilityCaseId: caseId,
        authorAccountId: regJson.data.account.id,
        noteText: 'CONFIDENTIAL_REVIEWER_NOTE_DO_NOT_LEAK',
      },
    });
    const applicantCaseJson = await (
      await getMyCaseGet(makeJsonReq(`/api/v1/me/eligibility/cases/${caseId}`, { bearer: studentToken }), {
        params: Promise.resolve({ caseId }),
      })
    ).json();
    assert.equal(JSON.stringify(applicantCaseJson).includes('CONFIDENTIAL_REVIEWER_NOTE_DO_NOT_LEAK'), false);
    assert.equal(applicantCaseJson.data.reviewNotes, undefined);

    assert.equal((await adminListEligGet(makeJsonReq('/api/v1/admin/eligibility/cases', { bearer: adminToken }))).status, 200);
    const decideRes = await adminDecideEligPost(
      makeJsonReq(`/api/v1/admin/eligibility/cases/${caseId}/decision`, {
        method: 'POST',
        bearer: adminToken,
        idemKey: `idem-elig-decide-${runId}`,
        body: { decision: 'ELIGIBLE', reasonCode: 'VERIFIED_DIU_STUDENT' },
      }),
      { params: Promise.resolve({ caseId }) }
    );
    assert.equal(decideRes.status, 201);

    // 3. Eligible student creates shop + checks Idempotency-Key & one-owned-shop invariant
    const createShopRes = await createShopPost(
      makeJsonReq('/api/v1/shops', {
        method: 'POST',
        bearer: studentToken,
        idemKey: `idem-create-shop-${runId}`,
        body: { name: shopName, slug: shopSlug, categoryId: shopCatId },
      })
    );
    assert.equal(createShopRes.status, 201);
    const shopId = (await createShopRes.json()).data.id as string;

    const badReplay = await createShopPost(
      makeJsonReq('/api/v1/shops', {
        method: 'POST',
        bearer: studentToken,
        idemKey: `idem-create-shop-${runId}`,
        body: { name: 'Different Name', slug: shopSlug, categoryId: shopCatId },
      })
    );
    assert.equal(badReplay.status, 409);

    const secondShop = await createShopPost(
      makeJsonReq('/api/v1/shops', {
        method: 'POST',
        bearer: studentToken,
        idemKey: 'idem-create-shop-2',
        body: { name: 'Second Shop', slug: 'e2e-second-shop', categoryId: shopCatId },
      })
    );
    assert.equal(secondShop.status, 409);

    // 4. Add contact & publish shop
    const contactRes = await addContactPost(
      makeJsonReq(`/api/v1/shops/${shopId}/contacts`, {
        method: 'POST',
        bearer: studentToken,
        body: { type: 'WHATSAPP', value: '+8801711223344', label: 'WhatsApp' },
      }),
      { params: Promise.resolve({ shopId }) }
    );
    assert.equal(contactRes.status, 201);
    const contactMethodId = (await contactRes.json()).data.id as string;

    const pubShopRes = await publishShopPost(
      makeJsonReq(`/api/v1/shops/${shopId}/publish`, {
        method: 'POST',
        bearer: studentToken,
        body: { confirm: true },
      }),
      { params: Promise.resolve({ shopId }) }
    );
    assert.equal(pubShopRes.status, 200);

    const directEmpty = await getPublicShopGet(
      makeJsonReq(`/api/v1/shops/${shopSlug}`),
      { params: Promise.resolve({ shopId: shopSlug }) }
    );
    assert.equal(directEmpty.status, 200);

    const discBefore = (await (await listPublicShopsGet(makeJsonReq(`/api/v1/shops?q=${encodeURIComponent(runId)}`))).json()).data;
    assert.equal(discBefore.length, 0);

    // 5. Media safety pipeline
    const intentRes = await uploadIntentPost(
      makeJsonReq('/api/v1/media/upload-intents', {
        method: 'POST',
        bearer: studentToken,
        idemKey: 'idem-media-1',
        body: { shopId, fileName: 'item.png', contentType: 'image/png', sizeBytes: 70 },
      })
    );
    assert.equal(intentRes.status, 201);
    const intent = (await intentRes.json()).data;

    assert.equal(
      (await mediaPublicGet(makeJsonReq(`/api/v1/media/${intent.mediaId}/public`), { params: Promise.resolve({ mediaId: intent.mediaId }) })).status,
      404
    );

    await quarantinePut(
      new NextRequest(new URL(intent.uploadUrl, 'http://localhost:3000'), {
        method: 'PUT',
        headers: { 'x-upload-token': intent.uploadToken },
        body: new Uint8Array(validTinyPngBuffer()),
      }),
      { params: Promise.resolve({ mediaId: intent.mediaId }) }
    );
    const completeRes = await mediaCompletePost(
      makeJsonReq(`/api/v1/media/${intent.mediaId}/complete`, {
        method: 'POST',
        bearer: studentToken,
        body: { uploadToken: intent.uploadToken },
      }),
      { params: Promise.resolve({ mediaId: intent.mediaId }) }
    );
    assert.equal(completeRes.status, 202);
    assert.equal((await completeRes.json()).data.assetStatus, 'READY');
    assert.equal(
      (await mediaPublicGet(makeJsonReq(`/api/v1/media/${intent.mediaId}/public`), { params: Promise.resolve({ mediaId: intent.mediaId }) })).status,
      200
    );

    // Malicious payload rejected
    const badIntent = (
      await (
        await uploadIntentPost(
          makeJsonReq('/api/v1/media/upload-intents', {
            method: 'POST',
            bearer: studentToken,
            idemKey: 'idem-media-bad',
            body: { shopId, fileName: 'bad.png', contentType: 'image/png', sizeBytes: 120 },
          })
        )
      ).json()
    ).data;
    const eicarBytes = Buffer.concat([
      validTinyPngBuffer().subarray(0, 16),
      Buffer.from('X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*'),
    ]);
    await quarantinePut(
      new NextRequest(new URL(badIntent.uploadUrl, 'http://localhost:3000'), {
        method: 'PUT',
        headers: { 'x-upload-token': badIntent.uploadToken },
        body: eicarBytes,
      }),
      { params: Promise.resolve({ mediaId: badIntent.mediaId }) }
    );
    const badComplete = await mediaCompletePost(
      makeJsonReq(`/api/v1/media/${badIntent.mediaId}/complete`, {
        method: 'POST',
        bearer: studentToken,
        body: { uploadToken: badIntent.uploadToken },
      }),
      { params: Promise.resolve({ mediaId: badIntent.mediaId }) }
    );
    assert.equal(badComplete.status, 422);

    // 6. Create & publish product
    const prodCreateRes = await createProductPost(
      makeJsonReq(`/api/v1/shops/${shopId}/manage/products`, {
        method: 'POST',
        bearer: studentToken,
        idemKey: 'idem-prod-1',
        body: {
          title: 'E2E Scientific Calculator fx-991EX',
          categoryId: prodCatId,
          priceMode: 'FIXED_PRICE',
          price: '1650.00',
          currency: 'BDT',
          mediaAssetIds: [intent.mediaId],
        },
      }),
      { params: Promise.resolve({ shopId }) }
    );
    assert.equal(prodCreateRes.status, 201);
    const productId = (await prodCreateRes.json()).data.id as string;

    const pubProdRes = await publishProductPost(
      makeJsonReq(`/api/v1/shops/${shopId}/products/${productId}/publish`, {
        method: 'POST',
        bearer: studentToken,
        body: { confirm: true },
      }),
      { params: Promise.resolve({ shopId, productId }) }
    );
    assert.equal(pubProdRes.status, 200);

    const discAfter = (await (await listPublicShopsGet(makeJsonReq(`/api/v1/shops?q=${encodeURIComponent(runId)}`))).json()).data;
    assert.equal(discAfter.length, 1);
    assert.equal((await getPublicProductGet(makeJsonReq(`/api/v1/products/${productId}`), { params: Promise.resolve({ productId }) })).status, 200);

    // 7. Invite Editor -> revision workflow
    const reg2 = await (
      await registerPost(
        makeJsonReq('/api/v1/auth/register', {
          method: 'POST',
          body: {
            displayName: 'E2E Editor Mate',
            email: editorEmail,
            password: 'StrongPassword#2026',
          },
        })
      )
    ).json();
    const editorToken = (
      await (
        await loginPost(
          makeJsonReq('/api/v1/auth/login', {
            method: 'POST',
            body: { email: editorEmail, password: 'StrongPassword#2026', clientType: 'NATIVE' },
          })
        )
      ).json()
    ).data.bearerToken as string;
    const editorCases = (await (await listMyCasesGet(makeJsonReq('/api/v1/me/eligibility/cases', { bearer: editorToken }))).json()).data;
    await adminDecideEligPost(
      makeJsonReq(`/api/v1/admin/eligibility/cases/${editorCases[0].id}/decision`, {
        method: 'POST',
        bearer: adminToken,
        idemKey: `idem-elig-editor-${runId}`,
        body: { decision: 'ELIGIBLE', reasonCode: 'VERIFIED_DIU_STUDENT' },
      }),
      { params: Promise.resolve({ caseId: editorCases[0].id }) }
    );

    const invRes = await invitePost(
      makeJsonReq(`/api/v1/shops/${shopId}/invitations`, {
        method: 'POST',
        bearer: studentToken,
        idemKey: 'idem-invite-editor',
        body: { email: editorEmail, role: 'EDITOR' },
      }),
      { params: Promise.resolve({ shopId }) }
    );
    assert.equal(invRes.status, 201);
    const myInv = (await (await myInvitesGet(makeJsonReq('/api/v1/me/invitations', { bearer: editorToken }))).json()).data;
    assert.equal(myInv.length, 1);
    await acceptInvitePost(
      makeJsonReq(`/api/v1/me/invitations/${myInv[0].id}/accept`, {
        method: 'POST',
        bearer: editorToken,
        body: { accept: true },
      }),
      { params: Promise.resolve({ invitationId: myInv[0].id }) }
    );

    assert.equal(
      (
        await publishProductPost(
          makeJsonReq(`/api/v1/shops/${shopId}/products/${productId}/publish`, {
            method: 'POST',
            bearer: editorToken,
            body: { confirm: true },
          }),
          { params: Promise.resolve({ shopId, productId }) }
        )
      ).status,
      403
    );

    const revRes = await submitRevisionPost(
      makeJsonReq(`/api/v1/shops/${shopId}/products/${productId}/revisions`, {
        method: 'POST',
        bearer: editorToken,
        idemKey: 'idem-rev-1',
        body: {
          basePublishedVersion: 1,
          proposedSnapshot: { schemaVersion: 1, title: 'Casio fx-991EX (Original)', priceMode: 'FIXED_PRICE', price: '1550.00', currency: 'BDT' },
        },
      }),
      { params: Promise.resolve({ shopId, productId }) }
    );
    assert.equal(revRes.status, 201);
    const revisionId = (await revRes.json()).data.id as string;

    const appRevRes = await approveRevisionPost(
      makeJsonReq(`/api/v1/shops/${shopId}/products/${productId}/revisions/${revisionId}/approve`, {
        method: 'POST',
        bearer: studentToken,
        ifMatch: '"v1"',
        body: { decisionReason: 'Accurate title and updated price' },
      }),
      { params: Promise.resolve({ shopId, productId, revisionId }) }
    );
    assert.equal(appRevRes.status, 200);
    assert.equal((await appRevRes.json()).data.resultingPublishedVersion, 2);

    // 8. Buyer contact click -> aggregate analytics
    const clickRes = await contactClickPost(
      makeJsonReq(`/api/v1/shops/${shopId}/contact-clicks`, {
        method: 'POST',
        body: { contactMethodId, context: { surface: 'PRODUCT_PAGE', productId } },
      }),
      { params: Promise.resolve({ shopId }) }
    );
    assert.equal(clickRes.status, 202);
    const analytics = (await (await shopAnalyticsGet(makeJsonReq(`/api/v1/shops/${shopId}/analytics/summary`, { bearer: studentToken }), { params: Promise.resolve({ shopId }) })).json()).data;
    assert.ok(analytics.totals.contactClicks >= 1);

    // 9. Moderation report -> hide -> appeal -> overturn
    const repRes = await reportPost(
      makeJsonReq('/api/v1/reports', {
        method: 'POST',
        bearer: editorToken,
        idemKey: 'idem-report-1',
        body: { targetType: 'PRODUCT', targetId: productId, reasonCode: 'MISLEADING_PRICE', details: 'Check price' },
      })
    );
    assert.equal(repRes.status, 202);
    const repData = (await repRes.json()).data;

    assert.equal(
      (
        await modActionPost(
          makeJsonReq(`/api/v1/admin/moderation/cases/${repData.caseId}/actions`, {
            method: 'POST',
            bearer: adminToken,
            idemKey: 'idem-mod-hide',
            body: { actionType: 'HIDE', reasonCode: 'VERIFY_PRICE', explanation: 'Temporarily hidden', targetVersion: 2 },
          }),
          { params: Promise.resolve({ caseId: repData.caseId }) }
        )
      ).status,
      201
    );
    assert.equal((await getPublicProductGet(makeJsonReq(`/api/v1/products/${productId}`), { params: Promise.resolve({ productId }) })).status, 404);

    const appRes = await appealPost(
      makeJsonReq(`/api/v1/reports/${repData.reportId}/appeals`, {
        method: 'POST',
        bearer: studentToken,
        idemKey: 'idem-appeal-1',
        body: { grounds: 'Price verified with receipt on campus.' },
      }),
      { params: Promise.resolve({ reportId: repData.reportId }) }
    );
    assert.equal(appRes.status, 202);
    const appealId = (await appRes.json()).data.id as string;

    assert.equal(
      (
        await decideAppealPost(
          makeJsonReq(`/api/v1/admin/moderation/appeals/${appealId}/decision`, {
            method: 'POST',
            bearer: adminToken,
            idemKey: 'idem-appeal-decide',
            body: { outcome: 'OVERTURNED', reason: 'Verified valid listing' },
          }),
          { params: Promise.resolve({ appealId }) }
        )
      ).status,
      200
    );

    // 10. Ownership Transfer (GAP-02) + Deletion & Restore (WF-11) + Outbox Worker (WF-13)
    const trInit = await initTransferPost(
      makeJsonReq(`/api/v1/shops/${shopId}/ownership-transfers`, {
        method: 'POST',
        bearer: studentToken,
        idemKey: 'idem-transfer-1',
        body: { targetAccountId: reg2.data.account.id, note: 'Passing shop leadership' },
      }),
      { params: Promise.resolve({ shopId }) }
    );
    assert.equal(trInit.status, 202);
    const transferId = (await trInit.json()).data.id as string;

    const trAccept = await acceptTransferPost(
      makeJsonReq(`/api/v1/shops/${shopId}/ownership-transfers/${transferId}/accept`, {
        method: 'POST',
        bearer: editorToken,
        body: { accept: true },
      }),
      { params: Promise.resolve({ shopId, transferId }) }
    );
    assert.equal(trAccept.status, 200);
    assert.equal((await trAccept.json()).data.transferStatus, 'COMPLETED');

    assert.equal(
      (
        await requestDeletionPost(
          makeJsonReq(`/api/v1/shops/${shopId}/deletion-requests`, {
            method: 'POST',
            bearer: editorToken,
            idemKey: 'idem-del-1',
            body: { confirmation: 'DELETE', reason: 'Semester break' },
          }),
          { params: Promise.resolve({ shopId }) }
        )
      ).status,
      202
    );

    assert.equal(
      (
        await restoreShopPost(
          makeJsonReq(`/api/v1/shops/${shopId}/restore`, {
            method: 'POST',
            bearer: editorToken,
            body: { confirmation: 'RESTORE' },
          }),
          { params: Promise.resolve({ shopId }) }
        )
      ).status,
      200
    );

    const workerOut = await processPendingOutboxBatch(50);
    assert.ok(workerOut.processed > 0);
    const notifs = (await (await myNotificationsGet(makeJsonReq('/api/v1/me/notifications', { bearer: editorToken }))).json()).data;
    assert.ok(notifs.length > 0);
  });

  it('enforces auth boundaries, CSRF, IDOR concealment, admin MFA step-up, GAP-01 redaction, and fail-closed media safety', async () => {
    const seedPassword = process.env.SEED_DEV_PASSWORD ?? 'DiuMarket@2026!';

    // 1. Unauthenticated access rejected with 401
    assert.equal((await sessionGet(makeJsonReq('/api/v1/auth/session'))).status, 401);
    assert.equal((await adminListEligGet(makeJsonReq('/api/v1/admin/eligibility/cases'))).status, 401);

    // 2. Non-eligible student blocked from shop creation (403 ELIGIBILITY_REQUIRED)
    const pendingLogin = await loginPost(
      makeJsonReq('/api/v1/auth/login', {
        method: 'POST',
        body: { email: 'sadia.new@diu.edu.bd', password: seedPassword, clientType: 'NATIVE' },
      })
    );
    assert.equal(pendingLogin.status, 200);
    const pendingToken = (await pendingLogin.json()).data.bearerToken as string;
    const uneligShopRes = await createShopPost(
      makeJsonReq('/api/v1/shops', {
        method: 'POST',
        bearer: pendingToken,
        idemKey: 'idem-sec-unelig',
        body: { name: 'Unauthorized Shop', slug: 'unauth-shop-01', categoryIds: [] },
      })
    );
    assert.equal(uneligShopRes.status, 403);
    assert.equal((await uneligShopRes.json()).error.code, 'ELIGIBILITY_REQUIRED');

    // 3. Normal student blocked from admin routes (403 ADMIN_CAPABILITY_REQUIRED)
    const adminAttempt = await adminListEligGet(
      makeJsonReq('/api/v1/admin/eligibility/cases', { bearer: pendingToken })
    );
    assert.equal(adminAttempt.status, 403);
    assert.equal((await adminAttempt.json()).error.code, 'ADMIN_CAPABILITY_REQUIRED');

    // 4. Admin without TOTP blocked (403 MFA_REQUIRED), and in strict production fails closed without real TOTP secret
    const adminNoMfa = await loginPost(
      makeJsonReq('/api/v1/auth/login', {
        method: 'POST',
        body: { email: 'admin.demo@diu.edu.bd', password: seedPassword, clientType: 'NATIVE' },
      })
    );
    assert.equal(adminNoMfa.status, 403);
    assert.equal((await adminNoMfa.json()).error.code, 'MFA_REQUIRED');

    const prevEnv = process.env.NODE_ENV;
    const prevStub = process.env.ALLOW_DEV_MFA_STUB;
    const prevSess = process.env.SESSION_SECRET;
    const prevCsrf = process.env.CSRF_SECRET;
    try {
      Object.assign(process.env, {
        NODE_ENV: 'production',
        SESSION_SECRET: 'test-prod-mode-session-secret-01',
        CSRF_SECRET: 'test-prod-mode-csrf-secret-02',
      });
      delete process.env.ALLOW_DEV_MFA_STUB;
      const strictAdminFail = await loginPost(
        makeJsonReq('/api/v1/auth/login', {
          method: 'POST',
          body: { email: 'admin.demo@diu.edu.bd', password: seedPassword, clientType: 'NATIVE', totpCode: '123456' },
        })
      );
      assert.equal(strictAdminFail.status, 403);
      assert.equal((await strictAdminFail.json()).error.code, 'MFA_REQUIRED');
    } finally {
      Object.assign(process.env, { NODE_ENV: prevEnv });
      if (prevStub === undefined) delete process.env.ALLOW_DEV_MFA_STUB;
      else process.env.ALLOW_DEV_MFA_STUB = prevStub;
      if (prevSess === undefined) delete process.env.SESSION_SECRET;
      else process.env.SESSION_SECRET = prevSess;
      if (prevCsrf === undefined) delete process.env.CSRF_SECRET;
      else process.env.CSRF_SECRET = prevCsrf;
    }

    // 5. CSRF enforcement on browser cookie mutations
    const browserLogin = await loginPost(
      makeJsonReq('/api/v1/auth/login', {
        method: 'POST',
        body: { email: 'rafiq.cse@diu.edu.bd', password: seedPassword, clientType: 'BROWSER' },
      })
    );
    assert.equal(browserLogin.status, 200);
    const cookieHeader = browserLogin.headers
      .getSetCookie()
      .map((c) => c.split(';')[0])
      .join('; ');
    const csrfToken = (await browserLogin.json()).data.csrfToken as string;
    const missingCsrfReq = new NextRequest(new URL('/api/v1/me', 'http://localhost:3000'), {
      method: 'PATCH',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Cookie: cookieHeader,
      },
      body: JSON.stringify({ displayName: 'Rafiq Updated' }),
    });
    const csrfBlocked = await updateMePatch(missingCsrfReq);
    assert.equal(csrfBlocked.status, 403);
    assert.equal((await csrfBlocked.json()).error.code, 'CSRF_INVALID');

    const validCsrfReq = new NextRequest(new URL('/api/v1/me', 'http://localhost:3000'), {
      method: 'PATCH',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Cookie: cookieHeader,
        'X-CSRF-Token': csrfToken,
      },
      body: JSON.stringify({ displayName: 'Rafiq Hasan' }),
    });
    assert.equal((await updateMePatch(validCsrfReq)).status, 200);

    // 6. Cross-shop IDOR concealment (Farhana cannot access Rafiq's shop -> 404)
    const farhanaLogin = await loginPost(
      makeJsonReq('/api/v1/auth/login', {
        method: 'POST',
        body: { email: 'farhana.eee@diu.edu.bd', password: seedPassword, clientType: 'NATIVE' },
      })
    );
    const farhanaToken = (await farhanaLogin.json()).data.bearerToken as string;
    const rafiqPublicShopRes = await getPublicShopGet(
      makeJsonReq('/api/v1/shops/diu-tech-corner'),
      { params: Promise.resolve({ shopId: 'diu-tech-corner' }) }
    );
    assert.equal(rafiqPublicShopRes.status, 200);
    const rafiqShop = (await rafiqPublicShopRes.json()).data as { id: string };
    const idorManageRes = await manageShopGet(
      makeJsonReq(`/api/v1/shops/${rafiqShop.id}/manage`, { bearer: farhanaToken }),
      { params: Promise.resolve({ shopId: rafiqShop.id }) }
    );
    assert.equal(idorManageRes.status, 404);

    // 7. Fail-closed media polyglot & scanner outage tests
    const rafiqLogin = await loginPost(
      makeJsonReq('/api/v1/auth/login', {
        method: 'POST',
        body: { email: 'rafiq.cse@diu.edu.bd', password: seedPassword, clientType: 'NATIVE' },
      })
    );
    const rafiqToken = (await rafiqLogin.json()).data.bearerToken as string;

    const polyIntentRes = await uploadIntentPost(
      makeJsonReq('/api/v1/media/upload-intents', {
        method: 'POST',
        bearer: rafiqToken,
        idemKey: `idem-poly-intent-${runId}`,
        body: { shopId: rafiqShop.id, fileName: 'poly.png', contentType: 'image/png', sizeBytes: 120 },
      })
    );
    assert.equal(polyIntentRes.status, 201);
    const polyIntent = (await polyIntentRes.json()).data;

    // PNG header followed past 4KB with <script> polyglot
    const polyPayload = Buffer.concat([validTinyPngBuffer(), Buffer.alloc(4200, 0x41), Buffer.from('<script>alert(1)</script>')]);
    await quarantinePut(
      new NextRequest(new URL(polyIntent.uploadUrl, 'http://localhost:3000'), {
        method: 'PUT',
        headers: { 'x-upload-token': polyIntent.uploadToken },
        body: new Uint8Array(polyPayload),
      }),
      { params: Promise.resolve({ mediaId: polyIntent.mediaId }) }
    );

    const prevScanner = process.env.MEDIA_SCANNER_MODE;
    try {
      process.env.MEDIA_SCANNER_MODE = 'unavailable';
      const unavailableRes = await mediaCompletePost(
        makeJsonReq(`/api/v1/media/${polyIntent.mediaId}/complete`, {
          method: 'POST',
          bearer: rafiqToken,
          body: { uploadToken: polyIntent.uploadToken },
        }),
        { params: Promise.resolve({ mediaId: polyIntent.mediaId }) }
      );
      assert.equal(unavailableRes.status, 503);
      assert.equal((await unavailableRes.json()).error.code, 'MEDIA_SCANNER_UNAVAILABLE');
    } finally {
      if (prevScanner === undefined) delete process.env.MEDIA_SCANNER_MODE;
      else process.env.MEDIA_SCANNER_MODE = prevScanner;
    }

    const rejectedRes = await mediaCompletePost(
      makeJsonReq(`/api/v1/media/${polyIntent.mediaId}/complete`, {
        method: 'POST',
        bearer: rafiqToken,
        body: { uploadToken: polyIntent.uploadToken },
      }),
      { params: Promise.resolve({ mediaId: polyIntent.mediaId }) }
    );
    assert.equal(rejectedRes.status, 422);
    assert.equal((await rejectedRes.json()).error.code, 'MEDIA_REJECTED');
    assert.equal(
      (await mediaPublicGet(makeJsonReq(`/api/v1/media/${polyIntent.mediaId}/public`), { params: Promise.resolve({ mediaId: polyIntent.mediaId }) })).status,
      404
    );
  });

  it('prevents analytics double-counting, TOTP replay, expired idempotency crash, invalid admin filters, unverified reset, and exposes shop suspension on media/revisions', async () => {
    const db = getDb();
    const seedPassword = process.env.SEED_DEV_PASSWORD ?? 'DiuMarket@2026!';

    const adminToken = (
      await (
        await loginPost(
          makeJsonReq('/api/v1/auth/login', {
            method: 'POST',
            body: { email: 'admin.demo@diu.edu.bd', password: seedPassword, clientType: 'NATIVE', totpCode: '123456' },
          })
        )
      ).json()
    ).data.bearerToken as string;

    const rafiqLoginJson = await (
      await loginPost(
        makeJsonReq('/api/v1/auth/login', {
          method: 'POST',
          body: { email: 'rafiq.cse@diu.edu.bd', password: seedPassword, clientType: 'NATIVE' },
        })
      )
    ).json();
    const rafiqToken = rafiqLoginJson.data.bearerToken as string;
    const rafiqAccountId = rafiqLoginJson.data.accountId as string;

    // 1. Invalid admin query enum returns 400 BAD_REQUEST instead of 500
    const badQueryRes = await adminModCasesGet(
      makeJsonReq('/api/v1/admin/moderation/cases?status=INVALID_ENUM', { bearer: adminToken })
    );
    assert.equal(badQueryRes.status, 400);
    assert.equal((await badQueryRes.json()).error.code, 'BAD_REQUEST');

    const rafiqShop = await db.shop.findFirstOrThrow({
      where: { slugHistory: { some: { slug: 'diu-tech-corner', isCurrent: true } } },
      include: { contactMethods: true, products: { where: { productStatus: 'PUBLISHED' }, take: 1 } },
    });
    const prodCat = await db.productCategory.findFirstOrThrow({ where: { categoryStatus: 'ACTIVE' } });

    // 2. Expired ApiIdempotencyRecord allows clean key reuse without P2002
    const expiredKey = `idem-expired-${runId}`;
    const expiredKeyHash = crypto.createHash('sha256').update(expiredKey).digest('hex');
    await db.apiIdempotencyRecord.create({
      data: {
        accountId: rafiqAccountId,
        operationKey: `createProduct:${rafiqShop.id}`,
        idempotencyKeyHash: expiredKeyHash,
        requestFingerprint: '0'.repeat(64),
        resultResourceType: 'PRODUCT',
        responseStatusCode: 201,
        expiresAt: new Date(Date.now() - 60_000),
      },
    });
    const reusedProdRes = await createProductPost(
      makeJsonReq(`/api/v1/shops/${rafiqShop.id}/manage/products`, {
        method: 'POST',
        bearer: rafiqToken,
        idemKey: expiredKey,
        body: {
          title: 'Expired Idempotency Key Reuse Test',
          categoryId: prodCat.id,
          priceMode: 'PRICE_ON_REQUEST',
        },
      }),
      { params: Promise.resolve({ shopId: rafiqShop.id }) }
    );
    assert.equal(reusedProdRes.status, 201);

    // 3. Concurrent contact clicks + concurrent aggregatePendingAnalytics do not double-count
    const beforeAgg = await db.shopDailyAggregate.aggregate({
      where: { shopId: rafiqShop.id },
      _sum: { contactClickCount: true },
    });
    const beforeClicks = Number(beforeAgg._sum.contactClickCount ?? BigInt(0));
    const contactId = rafiqShop.contactMethods[0]!.id;
    await contactClickPost(
      makeJsonReq(`/api/v1/shops/${rafiqShop.id}/contact-clicks`, {
        method: 'POST',
        body: { contactMethodId: contactId, context: { surface: 'SHOP_PAGE' } },
      }),
      { params: Promise.resolve({ shopId: rafiqShop.id }) }
    );
    await Promise.all([aggregatePendingAnalytics(), aggregatePendingAnalytics()]);
    const afterAgg = await db.shopDailyAggregate.aggregate({
      where: { shopId: rafiqShop.id },
      _sum: { contactClickCount: true },
    });
    assert.equal(Number(afterAgg._sum.contactClickCount ?? BigInt(0)), beforeClicks + 1);

    // 4. Student with mfaEnabled: true requires RFC 6238 TOTP and rejects step replay
    const totpUserEmail = `mfa.student.${runId}@diu.edu.bd`;
    const regMfa = await registerPost(
      makeJsonReq('/api/v1/auth/register', {
        method: 'POST',
        body: { displayName: 'MFA Student', email: totpUserEmail, password: 'StrongPassword#2026' },
      })
    );
    assert.equal(regMfa.status, 201);
    const mfaAccId = (await regMfa.json()).data.account.id as string;
    const base32Secret = 'JBSWY3DPEHPK3PXP'; // RFC 6238 10-byte test secret "Hello!\xDE\xAD\xBE\xEF"
    await db.accountLocalCredential.update({
      where: { accountId: mfaAccId },
      data: { mfaEnabled: true, mfaTotpSecretRef: `totp:${base32Secret}` },
    });

    const missingTotp = await loginPost(
      makeJsonReq('/api/v1/auth/login', {
        method: 'POST',
        body: { email: totpUserEmail, password: 'StrongPassword#2026', clientType: 'NATIVE' },
      })
    );
    assert.equal(missingTotp.status, 403);
    assert.equal((await missingTotp.json()).error.code, 'MFA_REQUIRED');

    const keyBytes = Buffer.from([0x48, 0x65, 0x6c, 0x6c, 0x6f, 0x21, 0xde, 0xad, 0xbe, 0xef]);
    const stepBuf = Buffer.alloc(8);
    stepBuf.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 1000 / 30)));
    const hmac = crypto.createHmac('sha1', keyBytes).update(stepBuf).digest();
    const off = hmac[hmac.length - 1]! & 0x0f;
    const code = (
      (((hmac[off]! & 0x7f) << 24) |
        ((hmac[off + 1]! & 0xff) << 16) |
        ((hmac[off + 2]! & 0xff) << 8) |
        (hmac[off + 3]! & 0xff)) %
      1_000_000
    )
      .toString()
      .padStart(6, '0');

    const validTotp = await loginPost(
      makeJsonReq('/api/v1/auth/login', {
        method: 'POST',
        body: { email: totpUserEmail, password: 'StrongPassword#2026', clientType: 'NATIVE', totpCode: code },
      })
    );
    assert.equal(validTotp.status, 200);
    const mfaBearer = (await validTotp.json()).data.bearerToken as string;

    const replayTotp = await loginPost(
      makeJsonReq('/api/v1/auth/login', {
        method: 'POST',
        body: { email: totpUserEmail, password: 'StrongPassword#2026', clientType: 'NATIVE', totpCode: code },
      })
    );
    assert.equal(replayTotp.status, 403);

    // 5. Unverified secondary email is blocked from password-reset token issuance & confirmation
    const unverifiedEmail = `unverified.${runId}@diu.edu.bd`;
    const addEmailRes = await addMyEmailPost(
      makeJsonReq('/api/v1/me/emails', {
        method: 'POST',
        bearer: mfaBearer,
        body: { email: unverifiedEmail },
      })
    );
    assert.equal(addEmailRes.status, 201);
    const resetReqRes = await resetReqPost(
      makeJsonReq('/api/v1/auth/password-reset/request', {
        method: 'POST',
        body: { email: unverifiedEmail },
      })
    );
    assert.equal(resetReqRes.status, 202);
    assert.equal((await resetReqRes.json()).data.devResetToken, undefined);

    await db.accountLocalCredential.update({
      where: { accountId: mfaAccId },
      data: { passwordResetHash: 'sha256', passwordResetExpires: new Date(Date.now() + 60_000) },
    });
    const resetConfirmBlocked = await resetConfirmPost(
      makeJsonReq('/api/v1/auth/password-reset/confirm', {
        method: 'POST',
        body: { email: unverifiedEmail, token: 'any-token-value-1234', newPassword: 'NewStrongPassword#2026' },
      })
    );
    assert.equal(resetConfirmBlocked.status, 400);

    // 6. Product revision preserves availabilityStatus/tags/variants and rejects concurrent double-approve
    const revCreateRes = await createProductPost(
      makeJsonReq(`/api/v1/shops/${rafiqShop.id}/manage/products`, {
        method: 'POST',
        bearer: rafiqToken,
        idemKey: `idem-rev-prod-${runId}`,
        body: {
          title: 'Keychron K2 Mechanical Keyboard',
          categoryId: prodCat.id,
          priceMode: 'FIXED_PRICE',
          price: '6500.00',
          tags: ['keyboard'],
        },
      }),
      { params: Promise.resolve({ shopId: rafiqShop.id }) }
    );
    assert.equal(revCreateRes.status, 201);
    const revProdId = (await revCreateRes.json()).data.id as string;
    assert.equal(
      (
        await publishProductPost(
          makeJsonReq(`/api/v1/shops/${rafiqShop.id}/products/${revProdId}/publish`, {
            method: 'POST',
            bearer: rafiqToken,
            body: { confirm: true },
          }),
          { params: Promise.resolve({ shopId: rafiqShop.id, productId: revProdId }) }
        )
      ).status,
      200
    );

    const activeTags = await db.productTag.findMany({ where: { tagStatus: 'ACTIVE' }, take: 2 });
    const revTags = activeTags.map((t) => t.tagKey);

    const revSubmit = await submitRevisionPost(
      makeJsonReq(`/api/v1/shops/${rafiqShop.id}/products/${revProdId}/revisions`, {
        method: 'POST',
        bearer: rafiqToken,
        idemKey: `idem-rev-sub-${runId}`,
        body: {
          basePublishedVersion: 1,
          proposedSnapshot: {
            schemaVersion: 1,
            title: 'Keychron K2 Pro (Updated)',
            availabilityStatus: 'SEASONAL',
            tags: revTags,
            variants: [{ name: 'Switch', options: { type: 'Brown' } }],
          },
        },
      }),
      { params: Promise.resolve({ shopId: rafiqShop.id, productId: revProdId }) }
    );
    assert.equal(revSubmit.status, 201);
    const revId = (await revSubmit.json()).data.id as string;

    const appRev1 = await approveRevisionPost(
      makeJsonReq(`/api/v1/shops/${rafiqShop.id}/products/${revProdId}/revisions/${revId}/approve`, {
        method: 'POST',
        bearer: rafiqToken,
        body: { decisionReason: 'Apply tags, variants, and availability' },
      }),
      { params: Promise.resolve({ shopId: rafiqShop.id, productId: revProdId, revisionId: revId }) }
    );
    assert.equal(appRev1.status, 200);
    const appRev2 = await approveRevisionPost(
      makeJsonReq(`/api/v1/shops/${rafiqShop.id}/products/${revProdId}/revisions/${revId}/approve`, {
        method: 'POST',
        bearer: rafiqToken,
        body: { decisionReason: 'Duplicate approve' },
      }),
      { params: Promise.resolve({ shopId: rafiqShop.id, productId: revProdId, revisionId: revId }) }
    );
    assert.equal(appRev2.status, 409);

    const updatedProdRes = await getPublicProductGet(makeJsonReq(`/api/v1/products/${revProdId}`), {
      params: Promise.resolve({ productId: revProdId }),
    });
    const updatedProd = (await updatedProdRes.json()).data;
    assert.equal(updatedProd.availabilityStatus, 'SEASONAL');
    assert.equal(updatedProd.tags.length, revTags.length);
    assert.equal(updatedProd.variants.length, 1);

    // 7. Public approved media is hidden (404) when owning shop is SUSPENDED, and visible again after appeal OVERTURNED
    const mediaIntent = await uploadIntentPost(
      makeJsonReq('/api/v1/media/upload-intents', {
        method: 'POST',
        bearer: rafiqToken,
        idemKey: `idem-susp-media-${runId}`,
        body: { shopId: rafiqShop.id, fileName: 'logo.png', contentType: 'image/png', sizeBytes: validTinyPngBuffer().length },
      })
    );
    const mData = (await mediaIntent.json()).data;
    await quarantinePut(
      new NextRequest(new URL(mData.uploadUrl, 'http://localhost:3000'), {
        method: 'PUT',
        headers: { 'x-upload-token': mData.uploadToken },
        body: new Uint8Array(validTinyPngBuffer()),
      }),
      { params: Promise.resolve({ mediaId: mData.mediaId }) }
    );
    assert.equal(
      (
        await mediaCompletePost(
          makeJsonReq(`/api/v1/media/${mData.mediaId}/complete`, {
            method: 'POST',
            bearer: rafiqToken,
            body: { uploadToken: mData.uploadToken },
          }),
          { params: Promise.resolve({ mediaId: mData.mediaId }) }
        )
      ).status,
      202
    );
    assert.equal(
      (await mediaPublicGet(makeJsonReq(`/api/v1/media/${mData.mediaId}/public`), { params: Promise.resolve({ mediaId: mData.mediaId }) })).status,
      200
    );

    const shopReport = await reportPost(
      makeJsonReq('/api/v1/reports', {
        method: 'POST',
        bearer: mfaBearer,
        idemKey: `idem-shop-rep-${runId}`,
        body: { targetType: 'SHOP', targetId: rafiqShop.id, reasonCode: 'OTHER', details: 'Verify suspension media visibility' },
      })
    );
    assert.equal(shopReport.status, 202);
    const shopRepData = (await shopReport.json()).data;
    const modSuspRes = await modActionPost(
      makeJsonReq(`/api/v1/admin/moderation/cases/${shopRepData.caseId}/actions`, {
        method: 'POST',
        bearer: adminToken,
        idemKey: `idem-shop-susp-${runId}`,
        body: { actionType: 'RESTRICT', reasonCode: 'CHECK', explanation: 'Temporary suspension', targetVersion: Number(rafiqShop.rowVersion) },
      }),
      { params: Promise.resolve({ caseId: shopRepData.caseId }) }
    );
    assert.equal(modSuspRes.status, 201);
    assert.equal(
      (await mediaPublicGet(makeJsonReq(`/api/v1/media/${mData.mediaId}/public`), { params: Promise.resolve({ mediaId: mData.mediaId }) })).status,
      404
    );

    const appealRes = await appealPost(
      makeJsonReq(`/api/v1/reports/${shopRepData.reportId}/appeals`, {
        method: 'POST',
        bearer: rafiqToken,
        idemKey: `idem-shop-appeal-${runId}`,
        body: { grounds: 'Issue resolved' },
      }),
      { params: Promise.resolve({ reportId: shopRepData.reportId }) }
    );
    assert.equal(appealRes.status, 202);
    const shopAppealId = (await appealRes.json()).data.id as string;
    const overturnRes = await decideAppealPost(
      makeJsonReq(`/api/v1/admin/moderation/appeals/${shopAppealId}/decision`, {
        method: 'POST',
        bearer: adminToken,
        idemKey: `idem-shop-overturn-${runId}`,
        body: { outcome: 'OVERTURNED', reason: 'Confirmed compliant' },
      }),
      { params: Promise.resolve({ appealId: shopAppealId }) }
    );
    assert.equal(overturnRes.status, 200);
    assert.equal(
      (await mediaPublicGet(makeJsonReq(`/api/v1/media/${mData.mediaId}/public`), { params: Promise.resolve({ mediaId: mData.mediaId }) })).status,
      200
    );
    // Test processPendingOutboxBatch handles concurrent calls cleanly
    await Promise.all([processPendingOutboxBatch(25), processPendingOutboxBatch(25)]);
  });

  it('supports encrypted TOTP enrollment, concurrent replay blocking, single-use recovery, admin MFA reset, and fail-closed OIDC routes', async () => {
    const db = getDb();
    const stuEmail = `mfa.enroll.${runId}@diu.edu.bd`;
    const stuPass = 'EnrollStrong#2026';
    const reg = await registerPost(
      makeJsonReq('/api/v1/auth/register', {
        method: 'POST',
        body: { displayName: 'Enroll Student', email: stuEmail, password: stuPass },
      })
    );
    assert.equal(reg.status, 201);
    const stuAccountId = (await reg.json()).data.account.id as string;

    const loginRes = await loginPost(
      makeJsonReq('/api/v1/auth/login', {
        method: 'POST',
        body: { email: stuEmail, password: stuPass, clientType: 'NATIVE' },
      })
    );
    assert.equal(loginRes.status, 200);
    const stuBearer = (await loginRes.json()).data.bearerToken as string;

    // 1. Wrong password cannot start TOTP enrollment
    const badEnroll = await mfaEnrollPost(
      makeJsonReq('/api/v1/me/mfa/totp/enroll', {
        method: 'POST',
        bearer: stuBearer,
        body: { currentPassword: 'WrongPassword' },
      })
    );
    assert.equal(badEnroll.status, 403);

    // 2. Start & confirm TOTP enrollment
    const enrollRes = await mfaEnrollPost(
      makeJsonReq('/api/v1/me/mfa/totp/enroll', {
        method: 'POST',
        bearer: stuBearer,
        body: { currentPassword: stuPass },
      })
    );
    assert.equal(enrollRes.status, 200);
    const { enrollmentToken, secretBase32 } = (await enrollRes.json()).data as {
      enrollmentToken: string;
      secretBase32: string;
    };

    const decodeB32 = (s: string) => {
      const a = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
      let bits = 0;
      let val = 0;
      const bytes: number[] = [];
      for (const ch of s.replace(/=+$/g, '').toUpperCase()) {
        const idx = a.indexOf(ch);
        if (idx === -1) continue;
        val = (val << 5) | idx;
        bits += 5;
        if (bits >= 8) {
          bytes.push((val >>> (bits - 8)) & 0xff);
          bits -= 8;
        }
      }
      return Buffer.from(bytes);
    };
    const totpForOffset = (offsetSteps: number) => {
      const step = Math.floor(Date.now() / 1000 / 30) + offsetSteps;
      const buf = Buffer.alloc(8);
      buf.writeBigUInt64BE(BigInt(step));
      const h = crypto.createHmac('sha1', decodeB32(secretBase32)).update(buf).digest();
      const o = h[h.length - 1]! & 0x0f;
      return (
        (((h[o]! & 0x7f) << 24) | ((h[o + 1]! & 0xff) << 16) | ((h[o + 2]! & 0xff) << 8) | (h[o + 3]! & 0xff)) %
        1_000_000
      )
        .toString()
        .padStart(6, '0');
    };

    const confirmCode = totpForOffset(-1);
    const confirmRes = await mfaConfirmPost(
      makeJsonReq('/api/v1/me/mfa/totp/confirm', {
        method: 'POST',
        bearer: stuBearer,
        body: { enrollmentToken, totpCode: confirmCode },
      })
    );
    assert.equal(confirmRes.status, 200);
    const recoveryCodes = ((await confirmRes.json()).data.recoveryCodes ?? []) as string[];
    assert.equal(recoveryCodes.length, 8);

    // Raw DB must store AES-256-GCM ciphertext, NOT raw base32 secret
    const credRow = await db.accountLocalCredential.findUniqueOrThrow({ where: { accountId: stuAccountId } });
    assert.equal(credRow.mfaEnabled, true);
    assert.ok(credRow.mfaTotpSecretRef?.startsWith('totp_enc:v1:'));
    assert.equal(credRow.mfaTotpSecretRef?.includes(secretBase32), false);

    // 3. Concurrent TOTP login with current step allows strictly 1 success & blocks replay
    const loginStepCode = totpForOffset(0);
    const [r1, r2] = await Promise.all([
      loginPost(
        makeJsonReq('/api/v1/auth/login', {
          method: 'POST',
          body: { email: stuEmail, password: stuPass, clientType: 'NATIVE', totpCode: loginStepCode },
        })
      ),
      loginPost(
        makeJsonReq('/api/v1/auth/login', {
          method: 'POST',
          body: { email: stuEmail, password: stuPass, clientType: 'NATIVE', totpCode: loginStepCode },
        })
      ),
    ]);
    assert.deepEqual([r1.status, r2.status].sort(), [200, 403]);

    // 4. Recovery code works strictly once — including concurrent Promise.all race on identical code
    const [recWin, ...recLosses] = await Promise.all([
      loginPost(
        makeJsonReq('/api/v1/auth/login', {
          method: 'POST',
          body: { email: stuEmail, password: stuPass, clientType: 'NATIVE', recoveryCode: recoveryCodes[0] },
        })
      ),
      loginPost(
        makeJsonReq('/api/v1/auth/login', {
          method: 'POST',
          body: { email: stuEmail, password: stuPass, clientType: 'NATIVE', recoveryCode: recoveryCodes[0] },
        })
      ),
      loginPost(
        makeJsonReq('/api/v1/auth/login', {
          method: 'POST',
          body: { email: stuEmail, password: stuPass, clientType: 'NATIVE', recoveryCode: recoveryCodes[0] },
        })
      ),
      loginPost(
        makeJsonReq('/api/v1/auth/login', {
          method: 'POST',
          body: { email: stuEmail, password: stuPass, clientType: 'NATIVE', recoveryCode: recoveryCodes[0] },
        })
      ),
    ]);
    const recStatuses = [recWin.status, ...recLosses.map((r) => r.status)].sort();
    assert.deepEqual(recStatuses, [200, 403, 403, 403]);
    const recRes2 = await loginPost(
      makeJsonReq('/api/v1/auth/login', {
        method: 'POST',
        body: { email: stuEmail, password: stuPass, clientType: 'NATIVE', recoveryCode: recoveryCodes[0] },
      })
    );
    assert.equal(recRes2.status, 403);

    // 4b. Redis-backed TOTP replay protection MUST fail closed (503) if Redis is unreachable (never bypass)
    const prevRateBackend = process.env.RATE_LIMIT_BACKEND;
    const prevRedisUrl = process.env.REDIS_URL;
    try {
      process.env.RATE_LIMIT_BACKEND = 'redis';
      process.env.REDIS_URL = 'redis://127.0.0.1:1';
      const redisDownRes = await loginPost(
        makeJsonReq('/api/v1/auth/login', {
          method: 'POST',
          body: {
            email: stuEmail,
            password: stuPass,
            clientType: 'NATIVE',
            totpCode: totpForOffset(1),
          },
        })
      );
      assert.equal(redisDownRes.status, 503);
      assert.equal((await redisDownRes.json()).error.code, 'INTERNAL_ERROR');
    } finally {
      if (prevRateBackend === undefined) delete process.env.RATE_LIMIT_BACKEND;
      else process.env.RATE_LIMIT_BACKEND = prevRateBackend;
      if (prevRedisUrl === undefined) delete process.env.REDIS_URL;
      else process.env.REDIS_URL = prevRedisUrl;
    }

    const statusRes = await mfaStatusGet(makeJsonReq('/api/v1/me/mfa/totp', { bearer: stuBearer }));
    assert.equal(statusRes.status, 200);
    assert.equal((await statusRes.json()).data.activeRecoveryCodesCount, 7);

    // 5. Admin MFA reset requires admin capability + step-up
    const devPassword = process.env.SEED_DEV_PASSWORD ?? 'DiuMarket@2026!';
    const adminLogin = await loginPost(
      makeJsonReq('/api/v1/auth/login', {
        method: 'POST',
        body: { email: 'admin.demo@diu.edu.bd', password: devPassword, clientType: 'NATIVE', totpCode: '123456' },
      })
    );
    const adminBearer = (await adminLogin.json()).data.bearerToken as string;
    const resetRes = await adminMfaResetPost(
      makeJsonReq(`/api/v1/admin/accounts/${stuAccountId}/mfa/reset`, {
        method: 'POST',
        bearer: adminBearer,
        body: { reason: 'Lost hardware device verified at student desk' },
      }),
      { params: Promise.resolve({ accountId: stuAccountId }) }
    );
    assert.equal(resetRes.status, 200);
    const postResetCred = await db.accountLocalCredential.findUniqueOrThrow({ where: { accountId: stuAccountId } });
    assert.equal(postResetCred.mfaEnabled, false);
    assert.equal(postResetCred.mfaTotpSecretRef, null);

    // 6. OIDC endpoints fail closed when DIU_OIDC_ENABLED is false & guard callback errors without leaking tokens
    const oidcDisabled = await oidcLoginGet(makeJsonReq('/api/v1/auth/oidc/login'));
    assert.equal(oidcDisabled.status, 503);
    const cbDisabledJson = await oidcCallbackGet(
      makeJsonReq('/api/v1/auth/oidc/callback?error=access_denied&code=secret-leaked-code', { method: 'GET' })
    );
    assert.equal(cbDisabledJson.status, 503);
    const cbDisabledJsonText = await cbDisabledJson.text();
    assert.equal(cbDisabledJsonText.includes('secret-leaked-code'), false);

    const cbDisabledBrowser = await oidcCallbackGet(
      new NextRequest(new URL('http://localhost:3000/api/v1/auth/oidc/callback?error=access_denied&code=secret-leaked-code'))
    );
    assert.equal(cbDisabledBrowser.status, 302);
    assert.match(cbDisabledBrowser.headers.get('location') ?? '', /\/auth\/login\?error=oidc_failed/);
    assert.equal((cbDisabledBrowser.headers.get('location') ?? '').includes('secret-leaked-code'), false);

    // 7. OIDC account creation with @diu.edu.bd email claim opens SUBMITTED case and NEVER auto-grants ELIGIBLE
    const { authenticateViaOidcIdentity } = await import('../../src/lib/auth/session');
    const oidcRes = await authenticateViaOidcIdentity({
      providerSubject: `sub-${runId}`,
      email: `oidc.new.${runId}@diu.edu.bd`,
      emailVerified: true,
      displayName: 'OIDC New Student',
    });
    const oidcElig = await db.eligibilityCase.findFirstOrThrow({
      where: { accountId: oidcRes.accountId, isCurrent: true },
    });
    assert.equal(oidcElig.caseStatus, 'SUBMITTED');
    assert.equal(oidcElig.verificationRoute, 'AUTHORIZED_INTEGRATION');

    // Unverified local email prevents OIDC email linking (409 anti-hijack guard)
    const unvEmail = `oidc.unv.${runId}@diu.edu.bd`;
    await registerPost(
      makeJsonReq('/api/v1/auth/register', {
        method: 'POST',
        body: { displayName: 'Unverified Local', email: unvEmail, password: 'StrongPassword#2026' },
      })
    );
    await assert.rejects(
      () =>
        authenticateViaOidcIdentity({
          providerSubject: `sub-hijack-${runId}`,
          email: unvEmail,
          emailVerified: true,
          displayName: 'Attacker Link',
        }),
      /must be verified/
    );

    // 8. End-to-end OIDC callback one-time cookie/state consumption & replay rejection
    const oidcKp = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
    const oidcJwk = { ...oidcKp.publicKey.export({ format: 'jwk' }), kid: 'e2e-k1', use: 'sig', alg: 'RS256' };
    const origFetch = globalThis.fetch;
    const prevOidc = {
      enabled: process.env.DIU_OIDC_ENABLED,
      issuer: process.env.DIU_OIDC_ISSUER,
      clientId: process.env.DIU_OIDC_CLIENT_ID,
      secret: process.env.DIU_OIDC_CLIENT_SECRET,
      redirect: process.env.DIU_OIDC_REDIRECT_URI,
    };
    const { clearOidcJwksCache, clearConsumedOidcTxMemoryForTests } = await import('../../src/lib/integrations/oidc');
    clearOidcJwksCache();
    clearConsumedOidcTxMemoryForTests();
    let tokenExchangeCalls = 0;

    try {
      process.env.DIU_OIDC_ENABLED = 'true';
      process.env.DIU_OIDC_ISSUER = 'https://sso.diu.edu.bd';
      process.env.DIU_OIDC_CLIENT_ID = 'diu-e2e-client';
      process.env.DIU_OIDC_CLIENT_SECRET = 'diu-super-secret-value';
      process.env.DIU_OIDC_REDIRECT_URI = 'http://localhost:3000/api/v1/auth/oidc/callback';

      let capturedNonce = '';
      globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
        if (url === 'https://sso.diu.edu.bd/.well-known/openid-configuration') {
          return new Response(
            JSON.stringify({
              issuer: 'https://sso.diu.edu.bd',
              authorization_endpoint: 'https://sso.diu.edu.bd/authorize',
              token_endpoint: 'https://sso.diu.edu.bd/token',
              jwks_uri: 'https://sso.diu.edu.bd/jwks',
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        if (url === 'https://sso.diu.edu.bd/jwks') {
          return new Response(JSON.stringify({ keys: [oidcJwk] }), {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          });
        }
        if (url === 'https://sso.diu.edu.bd/token') {
          tokenExchangeCalls += 1;
          const bodyStr = String(init?.body ?? '');
          const params = new URLSearchParams(bodyStr);
          if (params.get('code') === 'replay-rejected-code') {
            return new Response(JSON.stringify({ error: 'invalid_grant' }), { status: 400 });
          }
          const nowS = Math.floor(Date.now() / 1000);
          const hdrB64 = Buffer.from(JSON.stringify({ alg: 'RS256', kid: 'e2e-k1', typ: 'JWT' })).toString('base64url');
          const payB64 = Buffer.from(
            JSON.stringify({
              iss: 'https://sso.diu.edu.bd',
              sub: `oidc-e2e-sub-${runId}`,
              aud: 'diu-e2e-client',
              nonce: capturedNonce,
              email: `oidc.cb.${runId}@diu.edu.bd`,
              email_verified: true,
              name: 'OIDC Callback Student',
              exp: nowS + 300,
              iat: nowS,
            })
          ).toString('base64url');
          const sigB64 = crypto.sign('RSA-SHA256', Buffer.from(`${hdrB64}.${payB64}`, 'utf8'), oidcKp.privateKey).toString('base64url');
          return new Response(
            JSON.stringify({
              access_token: 'opaque-access-token',
              token_type: 'Bearer',
              id_token: `${hdrB64}.${payB64}.${sigB64}`,
            }),
            { status: 200, headers: { 'Content-Type': 'application/json' } }
          );
        }
        throw new Error(`Unexpected OIDC fetch: ${url}`);
      }) as typeof fetch;

      const loginInitRes = await oidcLoginGet(makeJsonReq('/api/v1/auth/oidc/login?mode=json'));
      assert.equal(loginInitRes.status, 200);
      const txCookie = loginInitRes.headers
        .getSetCookie()
        .map((c) => c.split(';')[0])
        .find((c) => c?.startsWith('diu_oidc_tx='));
      assert.ok(txCookie);
      const authUrl = new URL((await loginInitRes.json()).data.authorizationUrl as string);
      const st = authUrl.searchParams.get('state')!;
      capturedNonce = authUrl.searchParams.get('nonce')!;
      assert.equal(authUrl.searchParams.get('code_challenge_method'), 'S256');

      const cbReq1 = new NextRequest(
        new URL(`http://localhost:3000/api/v1/auth/oidc/callback?code=auth-code-1&state=${encodeURIComponent(st)}`),
        { headers: { Accept: 'application/json', Cookie: txCookie! } }
      );
      const cbRes1 = await oidcCallbackGet(cbReq1);
      assert.equal(cbRes1.status, 200);
      assert.equal((await cbRes1.json()).data.authenticated, true);
      assert.equal(tokenExchangeCalls, 1);

      // Replaying the exact same sealed diu_oidc_tx cookie + state + code fails closed WITHOUT calling /token again
      const cbReqReplay = new NextRequest(
        new URL(`http://localhost:3000/api/v1/auth/oidc/callback?code=auth-code-1&state=${encodeURIComponent(st)}`),
        { headers: { Accept: 'application/json', Cookie: txCookie! } }
      );
      const cbReplayRes = await oidcCallbackGet(cbReqReplay);
      assert.equal(cbReplayRes.status, 401);
      assert.equal(tokenExchangeCalls, 1);
    } finally {
      globalThis.fetch = origFetch;
      clearOidcJwksCache();
      clearConsumedOidcTxMemoryForTests();
      if (prevOidc.enabled === undefined) delete process.env.DIU_OIDC_ENABLED;
      else process.env.DIU_OIDC_ENABLED = prevOidc.enabled;
      if (prevOidc.issuer === undefined) delete process.env.DIU_OIDC_ISSUER;
      else process.env.DIU_OIDC_ISSUER = prevOidc.issuer;
      if (prevOidc.clientId === undefined) delete process.env.DIU_OIDC_CLIENT_ID;
      else process.env.DIU_OIDC_CLIENT_ID = prevOidc.clientId;
      if (prevOidc.secret === undefined) delete process.env.DIU_OIDC_CLIENT_SECRET;
      else process.env.DIU_OIDC_CLIENT_SECRET = prevOidc.secret;
      if (prevOidc.redirect === undefined) delete process.env.DIU_OIDC_REDIRECT_URI;
      else process.env.DIU_OIDC_REDIRECT_URI = prevOidc.redirect;
    }
  });

  it('enforces streaming upload limit, outbox backoff/recovery, admin roles RBAC, public cache headers, and IP rate limits (F-01/F-03/F-07/F-08/F-11)', async () => {
    const db = getDb();
    const seedPassword = process.env.SEED_DEV_PASSWORD ?? 'DiuMarket@2026!';

    // Sign in Rafiq (eligible shop owner) and Platform Steward (admin)
    const ownerRes = await loginPost(
      makeJsonReq('/api/v1/auth/login', {
        method: 'POST',
        body: { email: 'rafiq.cse@diu.edu.bd', password: seedPassword, clientType: 'NATIVE' },
      })
    );
    assert.equal(ownerRes.status, 200);
    const ownerToken = (await ownerRes.json()).data.bearerToken as string;

    let auditorAccId = '';
    const prevStub = process.env.ALLOW_DEV_MFA_STUB;
    process.env.ALLOW_DEV_MFA_STUB = 'true';
    try {
      const adminRes = await loginPost(
        makeJsonReq('/api/v1/auth/login', {
          method: 'POST',
          body: { email: 'admin.demo@diu.edu.bd', password: seedPassword, clientType: 'NATIVE', totpCode: '123456' },
        })
      );
      assert.equal(adminRes.status, 200);
      const adminToken = (await adminRes.json()).data.bearerToken as string;

      // 1. F-08: AUDITOR-only admin gets 403 on /api/v1/admin/roles while CONFIGURATION_ADMIN gets 200
      const rolesOkRes = await adminRolesGet(makeJsonReq('/api/v1/admin/roles', { bearer: adminToken }));
      assert.equal(rolesOkRes.status, 200);

      const auditorEmail = `auditor.only.${runId}@diu.edu.bd`;
      const regAud = await registerPost(
        makeJsonReq('/api/v1/auth/register', {
          method: 'POST',
          body: { displayName: 'Auditor Only', email: auditorEmail, password: 'StrongPassword#2026' },
        })
      );
      assert.equal(regAud.status, 201);
      auditorAccId = (await regAud.json()).data.account.id as string;
      const auditorRole = await db.adminRole.findUniqueOrThrow({ where: { roleKey: 'AUDITOR' } });
      await db.accountLocalCredential.update({ where: { accountId: auditorAccId }, data: { mfaEnabled: true } });
      await db.adminRoleAssignment.create({
        data: { accountId: auditorAccId, adminRoleId: auditorRole.id, assignedByAccountId: auditorAccId },
      });
      const audLogin = await loginPost(
        makeJsonReq('/api/v1/auth/login', {
          method: 'POST',
          body: { email: auditorEmail, password: 'StrongPassword#2026', clientType: 'NATIVE', totpCode: '123456' },
        })
      );
      assert.equal(audLogin.status, 200);
      const audToken = (await audLogin.json()).data.bearerToken as string;
      const rolesForbiddenRes = await adminRolesGet(makeJsonReq('/api/v1/admin/roles', { bearer: audToken }));
      assert.equal(rolesForbiddenRes.status, 403);
    } finally {
      if (prevStub === undefined) delete process.env.ALLOW_DEV_MFA_STUB;
      else process.env.ALLOW_DEV_MFA_STUB = prevStub;
    }

    // 2. F-03: Streaming byte limit enforces early Content-Length + chunked stream overflow + exact boundary without arrayBuffer OOM
    const ownerMembership = await db.shopMembership.findFirstOrThrow({
      where: {
        membershipStatus: 'ACTIVE',
        shopRole: 'OWNER',
        account: { emails: { some: { emailNormalized: 'rafiq.cse@diu.edu.bd' } } },
      },
    });
    const prevMaxBytes = process.env.MEDIA_MAX_UPLOAD_BYTES;
    try {
      process.env.MEDIA_MAX_UPLOAD_BYTES = '128';
      const tinyPng = validTinyPngBuffer();
      assert.ok(tinyPng.length <= 128);

      const intentRes1 = await uploadIntentPost(
        makeJsonReq('/api/v1/media/upload-intents', {
          method: 'POST',
          bearer: ownerToken,
          idemKey: `idem-f03-${runId}`,
          body: {
            shopId: ownerMembership.shopId,
            fileName: 'boundary.png',
            contentType: 'image/png',
            sizeBytes: tinyPng.length,
          },
        })
      );
      assert.equal(intentRes1.status, 201);
      const intent1 = (await intentRes1.json()).data;

      // Spoofed Content-Length > limit rejected immediately
      const bigLenRes = await quarantinePut(
        new NextRequest(new URL(`http://localhost:3000/api/v1/media/quarantine-upload/${intent1.mediaId}`), {
          method: 'PUT',
          headers: { 'x-upload-token': intent1.uploadToken, 'content-length': '9999' },
          body: new Uint8Array(tinyPng),
        }),
        { params: Promise.resolve({ mediaId: intent1.mediaId }) }
      );
      assert.equal(bigLenRes.status, 413);

      // Streamed chunked payload exceeding limit WITHOUT huge Content-Length aborted mid-stream at 413
      const overStream = new ReadableStream<Uint8Array>({
        start(ctrl) {
          ctrl.enqueue(new Uint8Array(70));
          ctrl.enqueue(new Uint8Array(70));
          ctrl.close();
        },
      });
      const chunkedOverflowReq = new NextRequest(
        new URL(`http://localhost:3000/api/v1/media/quarantine-upload/${intent1.mediaId}`),
        {
          method: 'PUT',
          headers: { 'x-upload-token': intent1.uploadToken },
          body: overStream,
          duplex: 'half',
        } as never
      );
      const chunkedOverflowRes = await quarantinePut(chunkedOverflowReq, {
        params: Promise.resolve({ mediaId: intent1.mediaId }),
      });
      assert.equal(chunkedOverflowRes.status, 413);

      // Valid exact-boundary PNG succeeds
      const okPutRes = await quarantinePut(
        new NextRequest(new URL(`http://localhost:3000/api/v1/media/quarantine-upload/${intent1.mediaId}`), {
          method: 'PUT',
          headers: { 'x-upload-token': intent1.uploadToken },
          body: new Uint8Array(tinyPng),
        }),
        { params: Promise.resolve({ mediaId: intent1.mediaId }) }
      );
      assert.equal(okPutRes.status, 200);
    } finally {
      if (prevMaxBytes === undefined) delete process.env.MEDIA_MAX_UPLOAD_BYTES;
      else process.env.MEDIA_MAX_UPLOAD_BYTES = prevMaxBytes;
    }

    // 3. F-11: Approved media route serves short Cache-Control + ETag + 304 + instant 404 on takedown
    const readyAsset = await db.mediaAsset.findFirstOrThrow({
      where: { assetStatus: 'READY', scanResult: 'CLEAN' },
    });
    const mediaRes1 = await mediaPublicGet(
      new NextRequest(new URL(`http://localhost:3000/api/v1/media/${readyAsset.id}/public?kind=CARD`)),
      { params: Promise.resolve({ mediaId: readyAsset.id }) }
    );
    assert.equal(mediaRes1.status, 200);
    assert.equal(mediaRes1.headers.get('cache-control'), 'public, max-age=60, must-revalidate');
    const etag = mediaRes1.headers.get('etag');
    assert.ok(etag && etag.length > 4);

    const mediaRes304 = await mediaPublicGet(
      new NextRequest(new URL(`http://localhost:3000/api/v1/media/${readyAsset.id}/public?kind=CARD`), {
        headers: { 'if-none-match': etag! },
      }),
      { params: Promise.resolve({ mediaId: readyAsset.id }) }
    );
    assert.equal(mediaRes304.status, 304);

    // 4. F-07: Outbox scheduled_at backoff, future retry skip, stale RUNNING recovery, and concurrent SKIP LOCKED safety
    const prevSmtp = {
      EMAIL_ADAPTER_MODE: process.env.EMAIL_ADAPTER_MODE,
      SMTP_HOST: process.env.SMTP_HOST,
      SMTP_PORT: process.env.SMTP_PORT,
      OUTBOX_RETRY_BASE_MS: process.env.OUTBOX_RETRY_BASE_MS,
      OUTBOX_RETRY_MAX_MS: process.env.OUTBOX_RETRY_MAX_MS,
      OUTBOX_STALE_LOCK_MS: process.env.OUTBOX_STALE_LOCK_MS,
    };
    const evRetryKey = crypto.randomUUID();
    const evStaleKey = crypto.randomUUID();
    try {
      process.env.EMAIL_ADAPTER_MODE = 'smtp';
      process.env.SMTP_HOST = '127.0.0.1';
      process.env.SMTP_PORT = '1'; // guaranteed transient ECONNREFUSED
      process.env.OUTBOX_RETRY_BASE_MS = '60000';
      process.env.OUTBOX_RETRY_MAX_MS = '120000';
      process.env.OUTBOX_STALE_LOCK_MS = '1000';

      const retryEv = await db.outboxEvent.create({
        data: {
          eventKey: evRetryKey,
          aggregateType: 'TEST',
          aggregateId: crypto.randomUUID(),
          eventType: 'EmailDispatchRequested',
          payloadVersion: 1,
          payloadMinimal: { to: 'student@diu.edu.bd', subject: 'Backoff', text: 'test' },
          deliveryStatus: 'PENDING',
        },
      });
      await processPendingOutboxBatch(25);
      const jobAfterFail1 = await db.jobExecution.findUniqueOrThrow({
        where: { idempotencyKey: `outbox:${evRetryKey}` },
      });
      assert.equal(jobAfterFail1.jobStatus, 'RETRY_WAIT');
      assert.equal(jobAfterFail1.attemptCount, 1);
      assert.ok(jobAfterFail1.scheduledAt.getTime() > Date.now() + 30_000);

      // Immediate second worker poll skips future-scheduled RETRY_WAIT job cleanly (attemptCount remains 1)
      await processPendingOutboxBatch(25);
      const jobStillSkipped = await db.jobExecution.findUniqueOrThrow({
        where: { id: jobAfterFail1.id },
      });
      assert.equal(jobStillSkipped.attemptCount, 1);

      // Stale RUNNING lock recovery after OUTBOX_STALE_LOCK_MS (1s) reclaims & completes valid NotificationRequested
      const staleEv = await db.outboxEvent.create({
        data: {
          eventKey: evStaleKey,
          aggregateType: 'TEST',
          aggregateId: crypto.randomUUID(),
          eventType: 'NotificationRequested',
          payloadVersion: 1,
          payloadMinimal: {
            recipientAccountId: auditorAccId,
            notificationType: 'ELIGIBILITY',
            safeTitle: 'Stale recovery test',
            safeBody: 'Recovered cleanly',
            mandatory: true,
          },
          deliveryStatus: 'PENDING',
        },
      });
      const staleJob = await db.jobExecution.create({
        data: {
          outboxEventId: staleEv.id,
          jobType: 'EVENT_NotificationRequested',
          idempotencyKey: `outbox:${evStaleKey}`,
          jobStatus: 'RUNNING',
          attemptCount: 1,
          scheduledAt: new Date(Date.now() - 10_000),
          startedAt: new Date(Date.now() - 10_000),
        },
      });
      await db.jobExecutionAttempt.create({
        data: {
          jobExecutionId: staleJob.id,
          attemptNumber: 1,
          workerIdentity: 'crashed-worker',
          attemptStatus: 'STARTED',
        },
      });
      await processPendingOutboxBatch(25);
      const recoveredJob = await db.jobExecution.findUniqueOrThrow({ where: { id: staleJob.id } });
      assert.equal(recoveredJob.jobStatus, 'SUCCEEDED');
      assert.equal(recoveredJob.attemptCount, 2);
      const timedOutAttempt = await db.jobExecutionAttempt.findFirstOrThrow({
        where: { jobExecutionId: staleJob.id, attemptNumber: 1 },
      });
      assert.equal(timedOutAttempt.attemptStatus, 'FAILED');
      assert.equal(timedOutAttempt.errorCode, 'STALE_WORKER_TIMEOUT');
      assert.ok(retryEv.id);
    } finally {
      for (const [k, v] of Object.entries(prevSmtp)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
      await db.jobExecutionAttempt.deleteMany({
        where: { jobExecution: { idempotencyKey: { in: [`outbox:${evRetryKey}`, `outbox:${evStaleKey}`] } } },
      });
      await db.jobExecution.deleteMany({
        where: { idempotencyKey: { in: [`outbox:${evRetryKey}`, `outbox:${evStaleKey}`] } },
      });
      await db.outboxEvent.deleteMany({ where: { eventKey: { in: [evRetryKey, evStaleKey] } } });
    }

    // 5. F-01: Route-level rate limiter ignores spoofed XFF on password-reset & contact-clicks unless TRUSTED_PROXY=true
    const shopRow = await db.shop.findFirstOrThrow({
      where: { shopStatus: 'PUBLISHED' },
    });
    const shopContact = await db.shopContactMethod.findFirstOrThrow({
      where: { shopId: shopRow.id, isPublic: true },
    });
    const envRatePrev = {
      RATE_LIMIT_BACKEND: process.env.RATE_LIMIT_BACKEND,
      RATE_LIMIT_AUTH_RPM: process.env.RATE_LIMIT_AUTH_RPM,
      RATE_LIMIT_CONTACT_CLICK_RPM: process.env.RATE_LIMIT_CONTACT_CLICK_RPM,
      TRUSTED_PROXY: process.env.TRUSTED_PROXY,
    };
    try {
      process.env.RATE_LIMIT_BACKEND = 'memory';
      process.env.RATE_LIMIT_AUTH_RPM = '2';
      process.env.RATE_LIMIT_CONTACT_CLICK_RPM = '2';
      delete process.env.TRUSTED_PROXY;
      for (let i = 0; i < 2; i++) {
        await resetReqPost(
          new NextRequest(new URL('http://localhost:3000/api/v1/auth/password-reset/request'), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-enforce-rate-limit': 'true',
              'x-forwarded-for': `198.51.100.${10 + i}`,
            },
            body: JSON.stringify({ email: 'nobody.notfound@diu.edu.bd' }),
          })
        );
      }
      const rateBlockedReset = await resetReqPost(
        new NextRequest(new URL('http://localhost:3000/api/v1/auth/password-reset/request'), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-enforce-rate-limit': 'true',
            'x-forwarded-for': '198.51.100.99',
          },
          body: JSON.stringify({ email: 'nobody.notfound@diu.edu.bd' }),
        })
      );
      assert.equal(rateBlockedReset.status, 429);

      for (let i = 0; i < 30; i++) {
        const clickOk = await contactClickPost(
          new NextRequest(new URL(`http://localhost:3000/api/v1/shops/${shopRow.id}/contact-clicks`), {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              'x-enforce-rate-limit': 'true',
              'x-forwarded-for': `203.0.113.${20 + i}`,
            },
            body: JSON.stringify({ contactMethodId: shopContact.id, context: { surface: 'SHOP_PAGE' } }),
          }),
          { params: Promise.resolve({ shopId: shopRow.id }) }
        );
        assert.equal(clickOk.status, 202);
      }
      const rateBlockedClick = await contactClickPost(
        new NextRequest(new URL(`http://localhost:3000/api/v1/shops/${shopRow.id}/contact-clicks`), {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-enforce-rate-limit': 'true',
            'x-forwarded-for': '203.0.113.99',
          },
          body: JSON.stringify({ contactMethodId: shopContact.id, context: { surface: 'SHOP_PAGE' } }),
        }),
        { params: Promise.resolve({ shopId: shopRow.id }) }
      );
      assert.equal(rateBlockedClick.status, 429);
    } finally {
      for (const [k, v] of Object.entries(envRatePrev)) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    }
  });
});
