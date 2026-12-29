import axe from 'axe-core';

/** Accessibility rules that jsdom can judge. Contrast is checked in a real browser. */
export async function accessibilityViolations(element: Element): Promise<string[]> {
  const result = await axe.run(element, { rules: { 'color-contrast': { enabled: false } } });
  return result.violations.map((violation) => `${violation.id}: ${violation.help}`);
}
