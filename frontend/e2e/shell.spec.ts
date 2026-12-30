import { expect, test } from '@playwright/test';

import {
  expectNoAccessibilityViolations,
  expectNoSidewaysScroll,
  expectNothingOverlaps,
  expectReadableText,
  signIn,
} from './support';

test('the header works from the keyboard alone', async ({ page }) => {
  await signIn(page, 'owner@coditas.com');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Check a codebase' })).toBeVisible();

  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();

  const account = page.getByRole('button', { name: 'Account' });
  await account.press('Enter');
  await expect(page.getByRole('link', { name: 'People' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('link', { name: 'People' })).toBeHidden();
  await expect(account).toBeFocused();

  await account.press('Enter');
  await page.getByRole('link', { name: 'People' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'People' })).toBeVisible();
  await expect(page.getByRole('main')).toBeFocused();
});

test('still light is kept after a reload', async ({ page }) => {
  await signIn(page, 'owner@coditas.com');
  await page.getByRole('button', { name: 'Account' }).click();
  await page.getByRole('button', { name: 'Still light' }).click();
  await page.reload();
  await page.getByRole('button', { name: 'Account' }).click();

  await expect(page.getByRole('button', { name: 'Still light' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
});

test('an invite turns a viewer into a member', async ({ page, browser }) => {
  await signIn(page, 'owner@coditas.com');
  await page.goto('/people');
  await page.getByLabel('Coditas email address').fill('newcomer@coditas.com');
  await page.getByRole('button', { name: 'Create invite link' }).click();
  const link = await page.getByText('/sign-in?invite=').textContent();

  const context = await browser.newContext();
  const guest = await context.newPage();
  await signIn(guest, 'newcomer@coditas.com');
  await expect(guest.getByText('You need an invite to check code.')).toBeVisible();
  await guest.goto('/people');
  await expect(guest.getByRole('heading', { name: 'Check a codebase' })).toBeVisible();

  await signIn(guest, 'newcomer@coditas.com', link!.trim());
  await expect(guest.getByLabel('Public GitHub repository')).toBeVisible();
  await context.close();
});

test('an outside address is refused with a reason', async ({ page }) => {
  await page.goto('/sign-in');
  await page.getByLabel('Email address').fill('someone@gmail.com');
  await page.getByLabel('Email address').press('Enter');

  await expect(page.getByRole('alert')).toHaveText('Only @coditas.com accounts can sign in.');
});

for (const width of [390, 1024, 1440]) {
  test(`screens pass the accessibility checks at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 864 });
    await page.goto('/sign-in');
    await expect(page.getByLabel('Email address')).toBeVisible();
    await expectNoAccessibilityViolations(page);
    await expectNothingOverlaps(page);
    await expectReadableText(page);

    await signIn(page, 'owner@coditas.com');
    for (const path of ['/', '/people', '/status']) {
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await page.waitForTimeout(1500);
      await expectNoAccessibilityViolations(page);
      await expectNoSidewaysScroll(page);
      await expectNothingOverlaps(page);
      await expectReadableText(page);
    }
  });
}
