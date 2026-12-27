import { expect, test } from '@playwright/test';

for (const width of [1280, 390]) {
  test(`Profile and plans present saving and plan choices at ${width}px`, async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/account?section=profile', { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle');
    await expect(page.getByTestId('profile-snapshot')).toContainText('In this browser, or in a location you choose');
    const saving = page.getByText('Google Drive autosave settings', { exact: true });
    await saving.click();
    await expect(page.getByLabel('Save after edits stop for')).toBeVisible();
    await page.getByText('Update checks', { exact: true }).click();
    await expect(page.getByRole('checkbox', { name: 'Show update notices' })).toBeVisible();
    const connections = page.getByRole('button', { name: 'Open connected accounts' });
    await connections.click();
    await expect(page.getByRole('region', { name: 'Connected accounts', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Close profile tool' }).click();
    await expect(connections).toBeFocused();

    for (const label of ['Email & identity', 'Sign-in & security']) {
      const opener = page.getByRole('button', { name: new RegExp(label) });
      await opener.click();
      await expect(page.getByRole('region', { name: 'Manage your account', exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Close profile tool' }).click();
      await expect(opener).toBeFocused();
      await expect(page).not.toHaveURL(/utility=/);
    }

    await page.goto('/plans', { waitUntil: 'domcontentloaded' });
    const free = page.locator('article').filter({ has: page.getByRole('heading', { name: 'Free', exact: true }) });
    await expect(free).toContainText('Free PDF, PNG and JPEG exports, including Tabletop Simulator sheets, include the CardForge watermark');
    const more = free.getByText('More about Free', { exact: true });
    await more.click();
    await expect(free.getByText('About 30 actions a month from ChatGPT or Claude')).toBeVisible();
  });
}

test('Profile Connected accounts retains simulated Drive returns and sign-in origin', async ({ page }) => {
  test.setTimeout(120_000);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [status, expected] of [['google-drive-connected', 'Google Drive connected'], ['google-drive-error', 'Google Drive could not be connected']] as const) {
    await page.goto(`/account?section=profile&utility=storage&storage=${status}&message=Disposable+cancel`, { waitUntil: 'networkidle' });
    const connections = page.getByRole('region', { name: 'Connected accounts', exact: true });
    await expect(connections).toBeVisible();
    await expect(connections.getByRole('status').filter({ hasText: expected })).toBeVisible();
    if (status === 'google-drive-error') await expect(connections).toContainText('Disposable cancel');
    const signIn = connections.getByRole('link', { name: 'Sign in to connect', exact: true }).first();
    const href = await signIn.getAttribute('href');
    expect(new URL(href!, 'https://cardforge.invalid').searchParams.get('redirect_url')).toBe('/account?section=profile&utility=storage');
  }
  await page.goto('/account?storage=google-drive-error&message=Disposable+cancel', { waitUntil: 'networkidle' });
  const libraryLocations = page.getByRole('region', { name: 'Locations', exact: true });
  await expect(libraryLocations).toBeVisible();
  await expect(libraryLocations.getByRole('status').filter({ hasText: 'Google Drive could not be connected' })).toContainText('Disposable cancel');
  await expect(page.getByRole('region', { name: 'CardForge Library' })).toBeVisible();
  // Locations shows what is saved in Drive; linking Drive points to Profile > Connected accounts.
  await libraryLocations.getByRole('button', { name: /Google Drive/ }).first().click();
  await expect(libraryLocations.getByRole('link', { name: 'Profile > Connected accounts', exact: true })).toHaveAttribute('href', '/account?section=profile&utility=storage');
});
