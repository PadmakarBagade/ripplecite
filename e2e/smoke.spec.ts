import { expect, test } from '@playwright/test';

const viewports = [
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'tablet', width: 768, height: 1024 },
  { name: 'mobile', width: 375, height: 812 },
];

for (const vp of viewports) {
  test(`landing and workspace shell render cleanly at ${vp.width}px`, async ({ page }) => {
    const consoleErrors: string[] = [];
    const pageErrors: string[] = [];

    page.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    page.on('pageerror', (err) => {
      pageErrors.push(err.message);
    });

    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.goto('/');
    await expect(
      page.getByRole('heading', { name: 'See the Ripple. Cite the Evidence. Close the Loop.' }),
    ).toBeVisible();

    const landingOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(landingOverflow).toBe(false);

    await page.goto('/app/repos/demo/map');
    await expect(page.getByRole('navigation', { name: 'Repository sections' })).toBeVisible();

    if (vp.width < 768) {
      await page.getByRole('button', { name: 'Open navigation menu' }).click();
      await expect(page.getByRole('dialog', { name: 'Navigation menu' })).toBeVisible();
      await page.getByRole('button', { name: 'Close navigation menu' }).click();
    } else {
      await expect(page.getByRole('navigation', { name: 'Primary navigation' })).toBeVisible();
    }

    // Ctrl+K command palette opens and closes via Escape
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('dialog', { name: 'Search Ripplecite' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog', { name: 'Search Ripplecite' })).not.toBeVisible();

    const appOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(appOverflow).toBe(false);

    const unexpectedConsoleErrors = consoleErrors.filter(
      (msg) => !msg.includes('503 (Service Unavailable)') && !msg.includes('401 (Unauthorized)'),
    );
    expect(unexpectedConsoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
}

test('dev-only design system route is excluded from production preview', async ({ page }) => {
  await page.goto('/__design-system');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});

test('login reflects auth backend configuration honestly', async ({ page }) => {
  const statusRes = await page.request.get('/api/v1/auth/status');
  expect(statusRes.ok()).toBe(true);
  const status = (await statusRes.json()) as { emailPassword: boolean };

  await page.goto('/login');
  if (status.emailPassword) {
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeEnabled();
    await expect(page.getByText(/authentication backend is not configured/i)).not.toBeVisible();
  } else {
    await expect(page.getByText(/authentication backend is not configured/i)).toBeVisible();
    await expect(page.getByRole('button', { name: 'Sign in' })).toBeDisabled();
  }
});

test('repository discovery page renders public URL import and GitHub App section', async ({
  page,
}) => {
  await page.goto('/app/repos/new');
  await expect(page.getByRole('heading', { name: 'Connect a repository' })).toBeVisible();
  await expect(page.getByLabel('Repository URL')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Import public URL' })).toBeVisible();
});

test('Phase 10 — all workspace tabs, keyboard landmarks, and landing screenshots', async ({
  page,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });

  const routes = [
    { path: '/app/repos/demo/map', screenshot: 'apps/web/public/screenshots/brain-map.png' },
    {
      path: '/app/repos/demo/impact',
      screenshot: 'apps/web/public/screenshots/impact-analysis.png',
    },
    {
      path: '/app/repos/demo/contracts',
      screenshot: 'apps/web/public/screenshots/change-contracts.png',
    },
    { path: '/app/repos/demo/explorer' },
    { path: '/app/repos/demo/assistant' },
    { path: '/app/repos/demo/docs' },
    { path: '/app/repos/demo/insights' },
  ];

  for (const r of routes) {
    await page.goto(r.path);
    await expect(page.getByRole('navigation', { name: 'Repository sections' })).toBeVisible();
    await expect(page.getByRole('main')).toBeVisible();

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(overflow).toBe(false);

    if (r.screenshot) {
      await page.waitForTimeout(300);
      await page.screenshot({ path: r.screenshot, fullPage: false });
    }
  }

  // Keyboard accessibility: Tab reaches interactive elements on landing page
  await page.goto('/');
  await page.keyboard.press('Tab');
  const activeTag = await page.evaluate(() => document.activeElement?.tagName ?? '');
  expect(['A', 'BUTTON', 'INPUT']).toContain(activeTag);
});
