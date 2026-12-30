import AxeBuilder from '@axe-core/playwright';
import { Page, expect } from '@playwright/test';

export async function signIn(page: Page, email: string, path = '/sign-in'): Promise<void> {
  await page.goto(path);
  await page.getByLabel('Email address').fill(email);
  await page.getByLabel('Email address').press('Enter');
  await expect(page.getByRole('heading', { name: 'Check a codebase' })).toBeVisible();
}

export async function expectNoAccessibilityViolations(page: Page): Promise<void> {
  const results = await new AxeBuilder({ page })
    .withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa'])
    .analyze();
  expect(results.violations).toEqual([]);
}

export async function expectNoSidewaysScroll(page: Page): Promise<void> {
  const overflows = await page.evaluate(
    () => document.documentElement.scrollWidth > window.innerWidth,
  );
  expect(overflows).toBe(false);
}

/**
 * Text over the light, which axe cannot judge. The text is hidden, the screen is
 * photographed, and each word is compared with the pixels that were behind it.
 */
export async function expectReadableText(page: Page): Promise<void> {
  const texts = await page.evaluate(() => {
    const found: { text: string; color: number[]; box: number[] }[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const element = node.parentElement!;
      const text = node.textContent!.trim();
      const style = getComputedStyle(element);
      if (!text || style.visibility !== 'visible' || element.closest(':disabled, .skip')) {
        continue;
      }
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const r of range.getClientRects()) {
        const inside = r.width > 1 && r.top >= 0 && r.bottom <= innerHeight;
        // Skip what is scrolled out of sight or covered by another layer.
        const top = inside && document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
        if (top && (top === element || element.contains(top))) {
          const color = style.color.match(/[\d.]+/g)!.map(Number);
          found.push({ text, color, box: [r.x, r.y, r.width, r.height] });
        }
      }
    }
    return found;
  });
  // The content security policy refuses a style tag, so the sheet is built in the page.
  await page.evaluate(() => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`*, *::placeholder { color: transparent !important;
      text-shadow: none !important; transition: none !important;
      caret-color: transparent !important }`);
    document.adoptedStyleSheets = [sheet];
  });
  const picture = (await page.screenshot({ scale: 'css' })).toString('base64');
  await page.evaluate(() => (document.adoptedStyleSheets = []));

  const faint = await page.evaluate(
    async ({ texts, picture }) => {
      const bytes = Uint8Array.from(atob(picture), (c) => c.charCodeAt(0));
      const image = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
      const canvas = document.createElement('canvas');
      canvas.width = image.width;
      canvas.height = image.height;
      const context = canvas.getContext('2d', { willReadFrequently: true })!;
      context.drawImage(image, 0, 0);
      const linear = (v: number) =>
        v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4;
      const light = ([r, g, b]: number[]) =>
        0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);

      return texts.flatMap(({ text, color, box }) => {
        const [x, y, w, h] = box.map(Math.round);
        const { data } = context.getImageData(x, y, Math.max(w, 1), Math.max(h, 1));
        const ratios: number[] = [];
        for (let i = 0; i < data.length; i += 4) {
          const behind = [data[i], data[i + 1], data[i + 2]];
          const alpha = color[3] ?? 1;
          const front = behind.map((b, c) => color[c] * alpha + b * (1 - alpha));
          const [hi, lo] = [light(front), light(behind)].sort((a, b) => b - a);
          ratios.push((hi + 0.05) / (lo + 0.05));
        }
        ratios.sort((a, b) => a - b);
        // A twentieth of the pixels may be a highlight or a hairline.
        const worst = ratios[Math.floor(ratios.length * 0.05)];
        return worst < 4.5 ? [`${worst.toFixed(2)} ${text}`] : [];
      });
    },
    { texts, picture },
  );
  expect(faint).toEqual([]);
}

/**
 * Nothing may run into anything else: no words over other words, no control over another or off
 * the edge of the screen, and no light of the report's beam across words.
 */
export async function expectNothingOverlaps(page: Page): Promise<void> {
  const clashes = await page.evaluate(() => {
    type Box = { left: number; top: number; right: number; bottom: number; name: string };
    const root = document.querySelector('dialog[open]') ?? document.body;
    const found: string[] = [];
    const meet = (a: Box, b: Box) =>
      a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;

    const words: { box: Box; node: Node }[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      const name = node.textContent!.trim().slice(0, 40);
      const element = node.parentElement!;
      if (!name || !element.checkVisibility({ visibilityProperty: true })) {
        continue;
      }
      if (element.closest('.skip, .sr-only')) {
        continue;
      }
      // What a scrolling area hides is not on the screen.
      const shown = { left: 0, top: -Infinity, right: innerWidth, bottom: Infinity };
      for (let at: HTMLElement | null = element; at; at = at.parentElement) {
        if (getComputedStyle(at).overflow !== 'visible') {
          const edge = at.getBoundingClientRect();
          shown.left = Math.max(shown.left, edge.left);
          shown.top = Math.max(shown.top, edge.top);
          shown.right = Math.min(shown.right, edge.right);
          shown.bottom = Math.min(shown.bottom, edge.bottom);
        }
      }
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const rect of range.getClientRects()) {
        // The box of a line is taller than its letters.
        const spare = rect.height * 0.14;
        const box = {
          name,
          left: Math.max(rect.left, shown.left),
          top: Math.max(rect.top + spare, shown.top),
          right: Math.min(rect.right, shown.right),
          bottom: Math.min(rect.bottom - spare, shown.bottom),
        };
        if (box.right - box.left > 1 && box.bottom - box.top > 1) {
          words.push({ box, node });
        }
      }
    }
    words.forEach(({ box, node }, i) => {
      for (const other of words.slice(i + 1)) {
        if (other.node !== node && meet(box, other.box)) {
          found.push(`"${box.name}" and "${other.box.name}"`);
        }
      }
    });

    const controls = [...root.querySelectorAll('.btn, .btn-main, .ask, .topbar-talk, .spectrum')]
      .filter((element) => element.checkVisibility())
      .map((element) => {
        const { left, top, right, bottom } = element.getBoundingClientRect();
        const name = element.textContent!.trim() || element.className;
        return { element, box: { left, top, right, bottom, name } };
      });
    controls.forEach(({ element, box }, i) => {
      if (box.left < -1 || box.right > innerWidth + 1) {
        found.push(`"${box.name}" leaves the screen`);
      }
      for (const other of controls.slice(i + 1)) {
        if (!element.contains(other.element) && meet(box, other.box)) {
          found.push(`"${box.name}" and "${other.box.name}"`);
        }
      }
    });

    const beam = document.querySelector<SVGPathElement>('.beam-core');
    if (beam && root === document.body) {
      const origin = beam.ownerSVGElement!.getBoundingClientRect();
      for (let at = 0; at < beam.getTotalLength(); at += 4) {
        const point = beam.getPointAtLength(at);
        const x = point.x + origin.left;
        const y = point.y + origin.top;
        for (const { box } of words) {
          if (x > box.left - 4 && x < box.right + 4 && y > box.top && y < box.bottom) {
            found.push(`the beam and "${box.name}"`);
          }
        }
      }
    }
    return [...new Set(found)];
  });
  expect(clashes).toEqual([]);
}
