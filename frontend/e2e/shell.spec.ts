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
  await expect(page.getByRole('link', { name: 'System status' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('link', { name: 'System status' })).toBeHidden();
  await expect(account).toBeFocused();

  await account.press('Enter');
  await page.getByRole('link', { name: 'System status' }).press('Enter');
  await expect(page.getByRole('heading', { name: 'System status' })).toBeVisible();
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

test('any employee can check code without an invite', async ({ page }) => {
  await signIn(page, 'newcomer@coditas.com');
  await expect(page.getByLabel('Public GitHub repository')).toBeVisible();
  await expect(page.getByText('You need an invite')).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Your reports' })).toBeVisible();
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
    for (const path of ['/', '/status']) {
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
