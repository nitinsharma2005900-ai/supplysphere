import { test, expect } from '@playwright/test';

const ROLE_LOGINS = [
  { email: 'procurement@supplysphere.io', expectedPath: '/procurement', heading: 'Procurement & Supplier Management' },
  { email: 'supplier@supplysphere.io', expectedPath: '/supplier', heading: 'Supplier Collaboration Portal' },
  { email: 'warehouse@supplysphere.io', expectedPath: '/warehouse', heading: 'Warehouse, Goods Receipt & Stock Ledger' },
  { email: 'planner@supplysphere.io', expectedPath: '/planning', heading: 'Production Planning, BOMs & Python MRP' },
  { email: 'quality@supplysphere.io', expectedPath: '/quality', heading: 'Quality Assurance & Batch Release' },
  { email: 'finance@supplysphere.io', expectedPath: '/finance', heading: 'Finance Reconciliation & Simulated Settlements' },
  { email: 'executive@supplysphere.io', expectedPath: '/dashboard', heading: 'Executive Operations Command' },
];

test.describe('SupplySphere Full-Stack E2E Verification', () => {
  test('landing page renders with zero console or page errors', async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('console', (msg) => {
      if (msg.type() === 'error') errors.push(msg.text());
    });

    await page.goto('/');
    await expect(page.getByText('Precision Control Over')).toBeVisible();
    await expect(page.getByText('Six Specialized Role Portals')).toBeVisible();
    expect(errors).toEqual([]);
  });

  for (const role of ROLE_LOGINS) {
    test(`authenticates ${role.email} and loads ${role.expectedPath}`, async ({ page }) => {
      const serverErrors: number[] = [];
      page.on('response', (res) => {
        if (res.status() >= 500) serverErrors.push(res.status());
      });

      await page.goto('/login');
      await page.locator('input[type="email"]').fill(role.email);
      await page.locator('input[type="password"]').fill('Supply@2026');
      await page.getByRole('button', { name: /Sign In & Open Workspace/i }).click();

      await page.waitForURL(`**${role.expectedPath}`, { timeout: 15000 });
      await expect(page.getByRole('heading', { name: role.heading })).toBeVisible({ timeout: 10000 });
      expect(serverErrors).toEqual([]);
    });
  }
});
