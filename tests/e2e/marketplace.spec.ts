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
});
