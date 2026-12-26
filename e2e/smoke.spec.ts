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

    expect(consoleErrors).toEqual([]);
    expect(pageErrors).toEqual([]);
  });
}

test('dev-only design system route is excluded from production preview', async ({ page }) => {
  await page.goto('/__design-system');
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
});

test('login shows honest not-configured state when auth backend is unset', async ({ page }) => {
  await page.goto('/login');
  await expect(page.getByText(/authentication backend is not configured/i)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeDisabled();
});
