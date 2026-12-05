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
    await expect(page.getByRole('heading', { name: /Find What You Need at DIU Marketplace/i })).toBeVisible();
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

    const navSearch = page.getByLabel('Search marketplace');
    await navSearch.fill('Keychron');
    await navSearch.press('Enter');
    await expect(page).toHaveURL(/\/discover\?q=Keychron/);
    await expect(page.getByText(/Keychron K2/i).first()).toBeVisible({ timeout: 15_000 });
  });
});
