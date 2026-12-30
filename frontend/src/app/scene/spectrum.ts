/**
 * Severity is colour, and colour is wavelength: worth a look is violet, critical is red.
 * The light, the report's lines and the words beside them all take their colour from here.
 */
import { Entry, ReportPage, Section } from '../features/report/markdown';

export type Level = 'look' | 'low' | 'faster' | 'medium' | 'high' | 'critical';

interface Band {
  level: Level;
  /** Wavelengths in nanometres, at the left and right edge. */
  from: number;
  to: number;
  /** Where the band starts and ends across a spectrum, from 0 to 1. */
  start: number;
  end: number;
}

const WIDTHS: [Level, number, number, number][] = [
  ['look', 418, 446, 1.15],
  ['low', 456, 482, 1],
  ['faster', 508, 540, 1.35],
  ['medium', 566, 583, 1.4],
  ['high', 590, 607, 1.8],
  ['critical', 622, 672, 1.7],
];

export const BANDS: readonly Band[] = (() => {
  const total = WIDTHS.reduce((sum, [, , , width]) => sum + width, 0);
  let at = 0;
  return WIDTHS.map(([level, from, to, width]) => {
    const start = at / total;
    at += width;
    return { level, from, to, start, end: at / total };
  });
})();

export const FIRST = 405;
export const LAST = 690;

const lobe = (x: number, height: number, middle: number, below: number, above: number) => {
  const d = (x - middle) * (x < middle ? below : above);
  return height * Math.exp(-0.5 * d * d);
};

/** A wavelength as linear sRGB: the CIE 1931 observer, fitted by Wyman and others in 2013. */
function linear(nm: number): number[] {
  const x =
    lobe(nm, 0.362, 442, 0.0624, 0.0374) +
    lobe(nm, 1.056, 599.8, 0.0264, 0.0323) +
    lobe(nm, -0.065, 501.1, 0.049, 0.0382);
  const y = lobe(nm, 0.821, 568.8, 0.0213, 0.0247) + lobe(nm, 0.286, 530.9, 0.0613, 0.0322);
  const z = lobe(nm, 1.217, 437, 0.0845, 0.0278) + lobe(nm, 0.681, 459, 0.0385, 0.0725);
  return [
    3.2406 * x - 1.5372 * y - 0.4986 * z,
    -0.9689 * x + 1.8758 * y + 0.0415 * z,
    0.0557 * x - 0.204 * y + 1.057 * z,
  ].map((value) => Math.max(value, 0));
}

const WHITE = [0, 1, 2].map((channel) => {
  let sum = 0;
  for (let i = 0; i < 400; i++) {
    sum += linear(FIRST + ((LAST - FIRST) * (i + 0.5)) / 400)[channel] / 400;
  }
  return sum;
});

/** The colour of one ray, scaled so that all of them together are white. */
export const rayColour = (nm: number): number[] =>
  linear(nm).map((value, channel) => value / WHITE[channel]);

/** The same colour at full strength, for CSS. `white` lightens it so that it can be read. */
export function hue(nm: number, alpha = 1, white = 0): string {
  const colour = linear(nm);
  const most = Math.max(...colour);
  const [r, g, b] = colour.map((value) => {
    const v = (value / most) * (1 - white) + white;
    return Math.round(255 * (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055));
  });
  return `rgb(${r} ${g} ${b} / ${alpha})`;
}

/** Where a wavelength belongs across a spectrum, from 0 to 1. */
export function across(nm: number): number {
  let from = FIRST;
  let x = 0;
  for (const band of BANDS) {
    const edge = 0.08 * (band.end - band.start);
    for (const [next, at] of [
      [band.from, band.start + edge],
      [band.to, band.end - edge],
    ]) {
      if (nm <= next) {
        return x + ((at - x) * (nm - from)) / (next - from);
      }
      from = next;
      x = at;
    }
  }
  return x + ((1 - x) * (Math.min(nm, LAST) - from)) / (LAST - from);
}

/** One finding as a line of light. */
export interface Line {
  level: Level;
  entry: Entry;
  x: number;
  nm: number;
}

const TONES: Record<string, Level> = {
  'tone-critical': 'critical',
  'tone-high': 'high',
  'tone-medium': 'medium',
  'tone-low': 'low',
};

/** A number from 0 to 1 that is always the same for the same finding. */
function share(text: string): number {
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  }
  hash = Math.imul(hash ^ (hash >>> 15), 2246822507);
  return ((hash ^ (hash >>> 13)) >>> 0) / 4294967296;
}

const levelOf = (section: Section, entry: Entry): Level =>
  / worth a look$/.test(section.title)
    ? 'look'
    : / to make it faster$/.test(section.title)
      ? 'faster'
      : (TONES[entry.tone] ?? 'low');

/** True for the sections whose entries are lines: not for false alarms that were removed. */
export const isLit = (section: Section): boolean =>
  /(^\d+ problems? to fix| to make it faster| worth a look)$/.test(section.title);

/**
 * Each finding's place comes from its own file, line and title, so a codebase keeps its
 * pattern from one report to the next, and two codebases never share one.
 */
export function spectrumOf(page: ReportPage): Line[] {
  return page.sections.filter(isLit).flatMap((section) =>
    section.entries.map((entry) => {
      const level = levelOf(section, entry);
      const band = BANDS.find((item) => item.level === level)!;
      const where = entry.where.map((span) => span.text).join('');
      const at = 0.04 + 0.92 * share(`${where} ${entry.title}`);
      return {
        level,
        entry,
        x: band.start + (band.end - band.start) * at,
        nm: band.from + (band.to - band.from) * at,
      };
    }),
  );
}
