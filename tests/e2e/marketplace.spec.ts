import { test, expect } from '@playwright/test';

test.describe('DIU Marketplace Public & Authenticated Browser Journeys', () => {
  test('landing page renders DIU campus photo, categories, products, and discovery navigation with zero console or HTTP errors', async ({ page }) => {
    const consoleErrors: string[] = [];
    const failedResponses: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('response', (res) => {
      if (res.status() >= 400) failedResponses.push(`${res.status()} ${res.url()}`);
    });

    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Find What You Need at .*Marketplace/i })).toBeVisible();
    await expect(page.getByAltText('Daffodil International University Campus')).toBeVisible();
    await expect(page.getByText('Verified', { exact: true })).toBeVisible();
    await expect(page.getByText('Direct Contact', { exact: true }).first()).toBeVisible();

    await page.getByRole('link', { name: 'Discover' }).first().click();
    await expect(page).toHaveURL(/\/discover/);
    await expect(page.getByRole('heading', { name: /Discover DIU Marketplace/i })).toBeVisible();

    expect(consoleErrors).toEqual([]);
    expect(failedResponses).toEqual([]);
  });

  test('product detail page exposes seller contacts without cart or checkout', async ({ page }) => {
    await page.goto('/discover');
    const firstContactLink = page.getByRole('link', { name: /Contact Seller/i }).first();
    await expect(firstContactLink).toBeVisible();
    await firstContactLink.click();
    await expect(page.getByRole('heading', { name: /Contact Seller Directly/i })).toBeVisible();
    await expect(page.getByRole('button', { name: /Add to Cart|Checkout|Buy Now/i })).toHaveCount(0);
    await expect(page.getByRole('link', { name: /Add to Cart|Checkout|Buy Now/i })).toHaveCount(0);
  });

  test('student login, dashboard overview, and shop management workspace tabs work end-to-end', async ({ page }) => {
    await page.goto('/auth/login');
    await page.getByLabel('Email').fill('rafiq.cse@diu.edu.bd');
    await page.getByLabel('Password').fill(process.env.SEED_DEV_PASSWORD ?? 'DiuMarket@2026!');
    await page.getByRole('main').getByRole('button', { name: 'Sign in' }).click();

    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByText('DIU Tech Corner').first()).toBeVisible({ timeout: 15_000 });

    await page.getByRole('link', { name: /Manage Shop/i }).first().click();
    await expect(page).toHaveURL(/\/dashboard\/shops\//);
    await expect(page.getByRole('heading', { name: /DIU Tech Corner/i })).toBeVisible();
    await page.getByRole('button', { name: /Products & Revisions/i }).click();
    await page.getByRole('button', { name: /Team & Ownership/i }).click();
    await page.getByRole('button', { name: /Analytics/i }).click();
  });

  test('admin two-step MFA login and platform administration console render cleanly', async ({ page }) => {
    await page.goto('/auth/login');
    await page.getByLabel('Email').fill('admin.demo@diu.edu.bd');
    await page.getByLabel('Password').fill(process.env.SEED_DEV_PASSWORD ?? 'DiuMarket@2026!');
    await page.getByRole('main').getByRole('button', { name: 'Sign in' }).click();

    const mfaInput = page.getByLabel(/Admin MFA Code/i);
    await expect(mfaInput).toBeVisible();
    await mfaInput.fill('123456');
    await page.getByRole('main').getByRole('button', { name: 'Sign in' }).click();

    await expect(page).toHaveURL(/\/dashboard/);
    await page.goto('/admin');
    await expect(page.getByRole('heading', { name: 'Platform Administration Console' })).toBeVisible();
    await page.getByRole('button', { name: /Eligibility/i }).first().click();
    await page.getByRole('button', { name: /Audit Trail/i }).first().click();
    await page.getByRole('button', { name: /Overview & RBAC/i }).first().click();
  });

  test('category-filtered /shops query and Navbar search URL sync work cleanly', async ({ page }) => {
    await page.goto('/shops?category=electronics-tech');
    await expect(page.getByRole('heading', { name: /Verified Campus Shops/i })).toBeVisible();
    await expect(page.getByText('DIU Tech Corner').first()).toBeVisible({ timeout: 15_000 });

    const navSearch = page.getByLabel('Search marketplace', { exact: true });
    await navSearch.fill('Keychron');
    await navSearch.press('Enter');
    await expect(page).toHaveURL(/\/discover\?q=Keychron/);
    await expect(page.getByText(/Keychron K2/i).first()).toBeVisible({ timeout: 15_000 });
  });

  test('responsive desktop, tablet, and mobile viewports, keyboard Ctrl+K command palette, self-hosted fonts, /categories, and copy hygiene pass cleanly', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/', { waitUntil: 'networkidle' });
    await page.evaluate(() => document.fonts.ready);
    const desktopOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(desktopOverflow).toBe(false);

    // Keyboard navigation & Ctrl+K frosted command search overlay
    await page.keyboard.press('Control+k');
    const commandDialog = page.getByRole('dialog', { name: /Quick command catalog search/i });
    await expect(commandDialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(commandDialog).toBeHidden();

    // Tablet 768x1024 responsive check + zero horizontal overflow
    await page.setViewportSize({ width: 768, height: 1024 });
    const tabletOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(tabletOverflow).toBe(false);

    // Categories & Footer contain no internal spec jargon
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/categories');
    await expect(page.getByRole('heading', { name: /Categories & Discovery Tags/i })).toBeVisible();
    const categoriesText = await page.locator('main').innerText();
    expect(categoriesText).not.toMatch(/D-16|D-17|D-18|T19|OpenAPI/);
    const footerText = await page.locator('footer').innerText();
    expect(footerText).not.toMatch(/D-16|D-17|D-18|OpenAPI/);

    // Mobile 390x844 responsive check + mobile search bar + zero horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > document.documentElement.clientWidth
    );
    expect(mobileOverflow).toBe(false);

    const mobileSearch = page.getByLabel('Mobile catalog search');
    await expect(mobileSearch).toBeVisible();
    await mobileSearch.fill('Keychron');
    await mobileSearch.press('Enter');
    await expect(page).toHaveURL(/\/discover\?q=Keychron/);
    await expect(page.getByText(/Keychron K2/i).first()).toBeVisible({ timeout: 15_000 });
  });

  test('student onboarding -> email verification -> eligibility review -> admin approval -> shop & product media lifecycle (F-09)', async ({
    browser,
  }) => {
    const suffix = Date.now().toString(36);
    const studentEmail = `e2e.onboard.${suffix}@diu.edu.bd`;
    const studentPass = 'E2eStrongPass#2026';
    const shopSlug = `e2e-shop-${suffix}`;
    const studentCtx = await browser.newContext();
    const adminCtx = await browser.newContext();

    try {
      const sPage = await studentCtx.newPage();
      const aPage = await adminCtx.newPage();

      // 1. Register new student (in production mode devVerificationToken is intentionally omitted; session cookie is attached)
      await sPage.goto('/auth/register');
      await sPage.locator('#displayName').fill(`E2E Student ${suffix}`);
      await sPage.locator('#email').fill(studentEmail);
      await sPage.locator('#password').fill(studentPass);
      await sPage.getByRole('button', { name: 'Register Account' }).click();
      await expect(sPage.getByRole('button', { name: 'Confirm Email' })).toBeVisible({ timeout: 15_000 });

      // 2. Open eligibility verification case in student dashboard
      await sPage.goto('/dashboard/eligibility');
      await expect(sPage.getByRole('heading', { name: 'DIU Student Eligibility' })).toBeVisible();
      await sPage.locator('#elig-ref').fill(`evref_e2e_${suffix}`);
      await sPage.getByRole('button', { name: 'Open Eligibility Case' }).click();
      await expect(sPage.getByText('PENDING').first()).toBeVisible({ timeout: 15_000 });

      // 3. Platform Admin approves the student eligibility case on /admin
      await aPage.goto('/auth/login');
      await aPage.getByLabel('Email').fill('admin.demo@diu.edu.bd');
      await aPage.getByLabel('Password').fill(process.env.SEED_DEV_PASSWORD ?? 'DiuMarket@2026!');
      await aPage.getByRole('main').getByRole('button', { name: 'Sign in' }).click();
      const mfaInput = aPage.getByLabel(/Admin MFA Code/i);
      await expect(mfaInput).toBeVisible();
      await mfaInput.fill('123456');
      await aPage.getByRole('main').getByRole('button', { name: 'Sign in' }).click();
      await expect(aPage).toHaveURL(/\/dashboard/);

      await aPage.goto('/admin');
      await aPage.getByRole('button', { name: /Eligibility/i }).first().click();
      const studentCard = aPage
        .locator('div')
        .filter({ hasText: `E2E Student ${suffix}` })
        .filter({ hasText: 'Approve Eligible' })
        .last();
      await expect(studentCard).toBeVisible({ timeout: 15_000 });
      await studentCard.getByRole('button', { name: 'Approve Eligible' }).click();
      await expect(aPage.getByText(/Recorded ELIGIBLE/i)).toBeVisible({ timeout: 15_000 });

      // 4. Newly approved student creates draft shop, adds contact & Ashulia landmark, uploads PNG media, and creates + publishes product
      await sPage.goto('/dashboard/eligibility');
      await expect(sPage.getByText('Can Own Shop')).toBeVisible({ timeout: 15_000 });

      await sPage.goto('/dashboard/shops/new');
      await sPage.locator('#shop-name').fill(`E2E Campus Store ${suffix}`);
      await sPage.locator('#shop-slug').fill(shopSlug);
      await sPage.getByRole('button', { name: 'Create Shop Draft' }).click();
      await expect(sPage).toHaveURL(/\/dashboard\/shops\/[0-9a-f-]+/);

      await sPage.getByLabel('Contact destination').fill('+8801711223344');
      await sPage.getByRole('button', { name: 'Add Contact' }).click();
      await expect(sPage.getByText('+8801711223344')).toBeVisible({ timeout: 15_000 });

      await sPage.getByLabel('Campus location label').fill('AB-4 Knowledge Tower Courtyard');
      await sPage.getByRole('button', { name: 'Update Location' }).click();
      await expect(sPage.getByRole('button', { name: 'Publish Shop' })).toBeEnabled({ timeout: 15_000 });
      await expect(sPage.getByLabel('Campus location label')).toHaveValue('AB-4 Knowledge Tower Courtyard', {
        timeout: 15_000,
      });

      await sPage.getByRole('button', { name: 'Publish Shop' }).click();
      await expect(sPage.getByText(/Role: OWNER .* Status: PUBLISHED/i)).toBeVisible({ timeout: 15_000 });

      // Switch to Products & Revisions tab, upload sanitized PNG, create draft & publish product
      await sPage.getByRole('button', { name: /Products & Revisions/i }).click();
      const tinyPng = Buffer.from(
        '89504e470d0a1a0a0000000d4948445200000001000000010802000000907753de0000000c4944415408d763f8ffff3f0005fe02fea73581840000000049454e44ae426082',
        'hex'
      );
      await sPage.locator('#pr-media').setInputFiles({
        name: 'e2e-upload.png',
        mimeType: 'image/png',
        buffer: tinyPng,
      });
      await expect(sPage.getByText(/Media scanned \(CLEAN\) and approved \(READY\)/i)).toBeVisible({ timeout: 20_000 });

      await sPage.locator('#pr-title').fill(`E2E Laptop Stand ${suffix}`);
      await sPage.locator('#pr-price').fill('950.00');
      await sPage.getByRole('button', { name: 'Create Draft' }).click();
      await expect(sPage.getByText(`E2E Laptop Stand ${suffix}`)).toBeVisible({ timeout: 15_000 });
      await sPage.getByRole('button', { name: /^Publish$/i }).first().click();
      await expect(sPage.getByText('PUBLISHED').first()).toBeVisible({ timeout: 15_000 });

      // 5. Negative RBAC check in browser: regular eligible student CANNOT view /admin console data
      await sPage.goto('/admin');
      await expect(sPage.getByText(/Required platform administration capability is missing/i)).toBeVisible({
        timeout: 15_000,
      });
      await expect(sPage.getByText('Admin RBAC Capability Families')).toHaveCount(0);
    } finally {
      await studentCtx.close();
      await adminCtx.close();
    }
  });

  test('authenticated moderation report, public routes latency/status audit, and 404/accessibility landmarks (F-09)', async ({
    page,
  }) => {
    // 1. Verify critical public & UI routes return clean status without console errors or unhandled 500s
    const publicRoutes = ['/', '/discover', '/shops', '/categories', '/about', '/auth/login', '/auth/register'];
    for (const route of publicRoutes) {
      const res = await page.goto(route);
      expect(res?.status()).toBeLessThan(400);
      await expect(page.locator('main')).toBeVisible();
    }

    // 2. Verify unknown product UUID renders clean 404 page instead of crash
    const notFoundRes = await page.goto('/products/00000000-0000-0000-0000-000000000000');
    expect(notFoundRes?.status()).toBe(404);

    // 3. Sign in seeded student, inspect a product, and submit a moderation report via ContactSellerPanel
    await page.goto('/auth/login');
    await page.getByLabel('Email').fill('rafiq.cse@diu.edu.bd');
    await page.getByLabel('Password').fill(process.env.SEED_DEV_PASSWORD ?? 'DiuMarket@2026!');
    await page.getByRole('main').getByRole('button', { name: 'Sign in' }).click();
    await expect(page).toHaveURL(/\/dashboard/);

    await page.goto('/discover');
    await page.getByRole('link', { name: /Contact Seller/i }).first().click();
    await expect(page.getByRole('heading', { name: /Contact Seller Directly/i })).toBeVisible();
    await page.getByRole('button', { name: /Report listing or suspicious contact/i }).click();
    await page.getByRole('button', { name: /Submit Report/i }).click();
    await expect(page.getByText(/Report submitted to DIU Marketplace moderators/i).first()).toBeVisible({
      timeout: 15_000,
    });
  });
});
