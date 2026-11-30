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

  test('interactive UI workflow: Procurement PO, Warehouse QR Scan, Python MRP, Incident Recovery & Global Search', async ({ page }) => {
    const serverErrors: number[] = [];
    page.on('response', (res) => {
      if (res.status() >= 500) serverErrors.push(res.status());
    });

    await page.goto('/login');
    await page.locator('input[type="email"]').fill('executive@supplysphere.io');
    await page.locator('input[type="password"]').fill('Supply@2026');
    await page.getByRole('button', { name: /Sign In & Open Workspace/i }).click();
    await page.waitForURL('**/dashboard', { timeout: 15000 });

    await page.getByLabel('Toggle theme').click();
    await page.getByLabel('Notifications').click();
    await expect(page.getByText('Notifications', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Close' }).click();

    await page.getByRole('link', { name: 'Procurement' }).click();
    await page.waitForURL('**/procurement');
    await expect(page.getByText('PO-2026-1001')).toBeVisible({ timeout: 10000 });
    await expect(page.locator('form select').nth(2).locator('option').first()).toBeAttached({ timeout: 5000 });
    await page.getByRole('button', { name: 'Create Purchase Order' }).click();
    await expect(page.getByText('Purchase order created successfully')).toBeVisible({ timeout: 10000 });
    await page.getByRole('button', { name: 'suppliers' }).click();
    await expect(page.getByRole('cell', { name: 'Apex Alloys Corp' })).toBeVisible();

    await page.getByRole('link', { name: 'Warehouse & Ledger' }).click();
    await page.waitForURL('**/warehouse');
    await page.getByRole('button', { name: 'QR / Barcode & CSV' }).click();
    await page.getByRole('button', { name: 'Scan' }).click();
    await expect(page.getByText('RM-STL-316')).toBeVisible({ timeout: 10000 });

    await page.getByRole('link', { name: 'MRP & Production' }).click();
    await page.waitForURL('**/planning');
    await page.getByRole('button', { name: 'Run MRP' }).click();
    await expect(page.getByText('Capacity Util')).toBeVisible({ timeout: 10000 });

    await page.getByRole('link', { name: 'Incident Recovery' }).click();
    await page.waitForURL('**/incidents');
    await page.getByRole('button', { name: 'Simulate Incident' }).click();
    await expect(page.getByText(/Simulated incident INC-/)).toBeVisible({ timeout: 10000 });

    expect(serverErrors).toEqual([]);
  });

  test('Procurement Officer sees read-only Finance and Warehouse without 403 errors', async ({ page }) => {
    const forbiddenErrors: number[] = [];
    page.on('response', (res) => {
      if (res.status() === 403 || res.status() >= 500) forbiddenErrors.push(res.status());
    });

    await page.goto('/login');
    await page.locator('input[type="email"]').fill('procurement@supplysphere.io');
    await page.locator('input[type="password"]').fill('Supply@2026');
    await page.getByRole('button', { name: /Sign In & Open Workspace/i }).click();
    await page.waitForURL('**/procurement', { timeout: 15000 });

    await page.getByRole('link', { name: 'Finance & Invoices' }).click();
    await page.waitForURL('**/finance');
    await expect(page.getByText(/Read-only financial view/i)).toBeVisible({ timeout: 10000 });
    await expect(page.getByRole('button', { name: /Pay \(ACH\)/i })).toHaveCount(0);

    await page.getByRole('link', { name: 'Warehouse & Ledger' }).click();
    await page.waitForURL('**/warehouse');
    await expect(page.getByRole('heading', { name: 'Bin-Level Inventory Balances' })).toBeVisible({ timeout: 10000 });
    await expect(page.getByText('Auditable Stock Adjustment')).toHaveCount(0);

    expect(forbiddenErrors).toEqual([]);
  });
});
