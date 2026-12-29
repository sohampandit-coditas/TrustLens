import { expect, test } from '@playwright/test';

import { expectNoAccessibilityViolations, expectNoSidewaysScroll, signIn } from './support';

test('the shell works from the keyboard alone', async ({ page }) => {
  await signIn(page, 'owner@coditas.com');
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Command Centre' })).toBeVisible();

  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('main')).toBeFocused();

  await page.getByRole('link', { name: 'Projects', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'Projects' })).toBeVisible();
  await expect(page.getByRole('main')).toBeFocused();

  await page.keyboard.press('Tab');
  await expect(page.getByLabel('New project name')).toBeFocused();
  await page.keyboard.type('Keyboard project');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Rename Keyboard project' })).toBeVisible();
});

test('the mobile menu opens, closes on Escape and never scrolls sideways', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page, 'owner@coditas.com');
  const menu = page.getByRole('button', { name: 'Menu' });

  await expect(page.getByRole('link', { name: 'People' })).toBeHidden();
  await menu.press('Enter');
  await expect(page.getByRole('link', { name: 'People' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('link', { name: 'People' })).toBeHidden();
  await expect(menu).toBeFocused();
  await expectNoSidewaysScroll(page);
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
  await expect(guest.getByRole('link', { name: 'Projects', exact: true })).toBeHidden();
  await guest.goto('/projects');
  await expect(guest.getByRole('heading', { name: 'Command Centre' })).toBeVisible();

  await signIn(guest, 'newcomer@coditas.com', link!.trim());
  await expect(guest.getByRole('link', { name: 'Projects', exact: true })).toBeVisible();
  await context.close();
});

test('an outside address is refused with a reason', async ({ page }) => {
  await page.goto('/sign-in');
  await page.getByLabel('Email address').fill('someone@gmail.com');
  await page.getByLabel('Email address').press('Enter');

  await expect(page.getByRole('alert')).toHaveText('Only @coditas.com accounts can sign in.');
});

test('screens pass the automated accessibility checks', async ({ page }) => {
  await page.goto('/sign-in');
  await expect(page.getByLabel('Email address')).toBeVisible();
  await expectNoAccessibilityViolations(page);

  await signIn(page, 'owner@coditas.com');
  for (const path of ['/', '/projects', '/people', '/gallery', '/status']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expectNoAccessibilityViolations(page);
  }
});
