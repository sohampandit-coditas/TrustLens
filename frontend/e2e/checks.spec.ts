/**
 * The screens for a check in every state. The API and the stream are stood in for here, so
 * each state can be held still; the backend tests cover what the real ones send.
 */
import { Page, WebSocketRoute, expect, test } from '@playwright/test';

import {
  expectNoAccessibilityViolations,
  expectNoSidewaysScroll,
  expectNothingOverlaps,
  expectReadableText,
  signIn,
} from './support';

const ID = '00000000-0000-4000-8000-000000000001';
const COUNTS = { problems: 12, faster: 2, worth_a_look: 3, false_alarms: 0 };
const GAP = 'Packages: osv.dev did not answer.';

const REPORT = [
  '# TrustLens report: acme/shop',
  '',
  'Checked 1 March 2026.',
  '',
  '## 1 problem to fix',
  '',
  '### \\<img src=https://outside.example/a.png\\>',
  '',
  'Severity: Critical. `app/a.js`, line 3',
  '',
  '**What is wrong.** Text from the code.',
  '',
  '```',
  '3  <script>alert(1)</script> ![x](https://outside.example/b.png)',
  '```',
  '',
  '## What was not checked',
  '',
  'Nothing was skipped.',
].join('\n');

/** Many findings, each with a long line of code above the faulty one. */
const BUSY = [
  '# TrustLens report: acme/shop',
  '',
  'Checked 1 March 2026.',
  '',
  '## 24 problems to fix',
  '',
  ...Array.from({ length: 24 }, (_, at) => [
    `### Finding ${at}`,
    '',
    `Severity: ${at % 2 ? 'High' : 'Critical'}. \`app/${at}.js\`, line 3`,
    '',
    '**What is wrong.** Text about the code.',
    '',
    '```',
    `2  ${'long line of code '.repeat(20)}`,
    '3  eval(input)',
    '```',
    '',
  ]).flat(),
].join('\n');

async function standIn(page: Page, status: string, stages: string[] = []) {
  const state = {
    status,
    stages,
    down: false,
    socket: null as WebSocketRoute | null,
    /** Stores a new state and says so on the stream. */
    move(next: string, done: string[]) {
      state.status = next;
      state.stages = done;
      state.socket!.send(JSON.stringify({ seq: 9, type: 'investigation.status' }));
    },
  };
  const check = () => ({
    id: ID,
    repository: 'acme/shop',
    status: state.status,
    stages: state.stages,
    reason: null,
    counts: state.status.startsWith('complete') ? COUNTS : null,
    gaps: state.status === 'complete_with_gaps' ? [GAP] : [],
    double_checked: false,
    progress: null,
    stack: null,
    last_seq: 1,
    created_at: '2026-03-01T10:00:00Z',
    updated_at: '2026-03-01T10:00:00Z',
  });
  await page.route(`**/api/v1/checks/${ID}`, (route) =>
    state.down ? route.abort() : route.fulfill({ json: check() }),
  );
  await page.route(`**/api/v1/investigations/${ID}/cancel`, (route) => {
    state.status = 'cancelled';
    return route.fulfill({ json: {} });
  });
  await page.route(`**/api/v1/investigations/${ID}/report`, (route) =>
    route.fulfill({ body: REPORT, contentType: 'text/markdown' }),
  );
  await page.routeWebSocket(/\/stream/, (socket) => {
    if (state.down) {
      void socket.close();
    } else {
      state.socket = socket;
    }
  });
  return state;
}

const open = async (page: Page) => {
  await signIn(page, 'owner@coditas.com');
  await page.goto(`/?check=${ID}`);
};

const lens = (page: Page, name: string) => page.getByRole('listitem').filter({ hasText: name });

/** The voice button in the header has water that moves whatever the check is doing. */
const HEADER = 88;

/** Two pictures of the bench, a moment apart, from `top` pixels down. */
async function moves(page: Page, top = 0): Promise<boolean> {
  const box = (await page.locator('.bench-canvas canvas').boundingBox())!;
  const clip = { ...box, y: box.y + top, height: box.height - top };
  const first = await page.screenshot({ clip });
  await page.waitForTimeout(700);
  return !first.equals(await page.screenshot({ clip }));
}

test('lenses follow the stored stages, also after a reload', async ({ page }) => {
  const state = await standIn(page, 'scanning', ['code']);
  await open(page);

  await expect(page.getByRole('heading', { name: 'Scanning' })).toBeVisible();
  await expect(lens(page, 'Getting the code')).toContainText('Done');
  await expect(lens(page, 'Scanning')).toContainText('Now');
  await page.reload();
  await expect(lens(page, 'Scanning')).toContainText('Now');

  state.move('reporting', ['code', 'scan']);
  await expect(page.getByRole('heading', { name: 'Writing the report' })).toBeVisible();
  await expect(lens(page, 'Scanning')).toContainText('Done');
});

test('losing the connection stops the movement until it is back', async ({ page }) => {
  const state = await standIn(page, 'scanning', ['code']);
  await open(page);
  await expect(page.getByRole('heading', { name: 'Scanning' })).toBeVisible();
  await expect.poll(() => moves(page, HEADER)).toBe(true);

  state.down = true;
  await state.socket!.close();
  await expect(page.getByText('Connection lost. Trying to reconnect.')).toBeVisible();
  await page.waitForTimeout(500);
  expect(await moves(page, HEADER)).toBe(false);

  state.down = false;
  await expect(page.getByText('Looking for security problems')).toBeVisible();
  await expect.poll(() => moves(page, HEADER)).toBe(true);
});

test('nothing moves when reduced motion is asked for', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await standIn(page, 'scanning', ['code']);
  await open(page);
  await expect(page.getByRole('heading', { name: 'Scanning' })).toBeVisible();
  await page.waitForTimeout(1000);

  expect(await moves(page)).toBe(false);
});

test('Stop ends the check', async ({ page }) => {
  await standIn(page, 'scanning', []);
  await open(page);
  await page.getByRole('button', { name: 'Stop' }).press('Enter');

  await expect(page.getByRole('heading', { name: 'Stopped' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Check another' })).toBeVisible();
});

test('a result leads to a download and to a report that stays plain text', async ({ page }) => {
  const outside: string[] = [];
  page.on('request', (request) => {
    if (request.url().includes('outside.example')) {
      outside.push(request.url());
    }
  });
  await standIn(page, 'complete', ['code', 'scan', 'report']);
  await open(page);

  const result = page.getByRole('region', { name: 'Result' });
  await expect(result).toContainText('12 problems to fix');
  await expect(result).toContainText('3 worth a look');
  await expect(page.getByRole('link', { name: 'Download report' })).toHaveAttribute(
    'href',
    `/api/v1/investigations/${ID}/report?download=true`,
  );
  await page.getByRole('link', { name: 'Read it here' }).press('Enter');

  const finding = page.getByRole('button', { name: '<img src=https://outside.example/a.png>' });
  await finding.press('Enter');
  await expect(page.getByText('<script>alert(1)</script>')).toBeVisible();
  await expect(page.locator('article img, article script')).toHaveCount(0);
  expect(outside).toEqual([]);
  await expectNoAccessibilityViolations(page);
  await expectReadableText(page);
});

const STATES = [
  { status: 'scanning', stages: ['code'], title: 'Scanning' },
  { status: 'complete', stages: ['code', 'scan', 'report'], title: 'Ready' },
  { status: 'complete_with_gaps', stages: ['code', 'scan', 'report'], title: 'Ready, with gaps' },
  { status: 'cancelled', stages: ['code'], title: 'Stopped' },
  { status: 'failed', stages: [], title: 'Could not finish' },
];

for (const width of [390, 1024, 1440]) {
  test(`every state of a check is readable at ${width}px`, async ({ page }) => {
    test.slow();
    await page.setViewportSize({ width, height: 864 });
    const state = await standIn(page, 'scanning');
    await signIn(page, 'owner@coditas.com');

    for (const { status, stages, title } of STATES) {
      state.status = status;
      state.stages = stages;
      await page.goto(`/?check=${ID}`);
      await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
      await page.waitForTimeout(1500);
      await expectNoAccessibilityViolations(page);
      await expectNoSidewaysScroll(page);
      await expectNothingOverlaps(page);
      await expectReadableText(page);
    }
  });
}

for (const [width, height] of [
  [360, 640],
  [768, 1024],
  [1100, 800],
  [1280, 720],
  [1920, 1080],
]) {
  test(`a report and a long reply keep to their own space at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await standIn(page, 'complete', ['code', 'scan', 'report']);
    await page.route(`**/api/v1/investigations/${ID}/talk`, (route) =>
      route.fulfill({ json: { typed: true, voice: false } }),
    );
    await page.route(`**/api/v1/investigations/${ID}/ask`, (route) =>
      route.fulfill({
        json: { answer: 'Change the query in app/data/users.js first. '.repeat(24) },
      }),
    );
    await page.route(`**/api/v1/investigations/${ID}/report`, (route) =>
      route.fulfill({ body: BUSY, contentType: 'text/markdown' }),
    );
    await signIn(page, 'owner@coditas.com');
    await page.goto(`/report/${ID}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForTimeout(500);
    await expectNoSidewaysScroll(page);
    await expectNothingOverlaps(page);

    for (const kind of await page.locator('.band:enabled').all()) {
      await kind.click();
      for (const finding of await page.locator('.finding-pick').all()) {
        await finding.click();
        await expect(page.locator('.code-lane .code-hit')).toHaveCount(1);
        await expectNothingOverlaps(page);
      }
    }

    await page.getByRole('button', { name: 'Ask about this report' }).click();
    await page.getByRole('button', { name: 'What should I fix first?' }).click();
    const captions = page.getByRole('group', { name: 'Captions' });
    await expect(captions).toContainText('Change the query');
    await expectNothingOverlaps(page);
    await expectNoAccessibilityViolations(page);

    const words = (await captions.boundingBox())!;
    const question = (await page
      .getByRole('button', { name: 'What should I fix first?' })
      .boundingBox())!;
    expect(words.height).toBeGreaterThan(80);
    expect(words.y + words.height).toBeLessThanOrEqual(question.y);
  });
}
