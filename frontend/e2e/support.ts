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
 * Text over the 3D scene, which axe cannot judge. The text is hidden, the screen is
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
