/** A label wanting to sit centred at `x`, hanging from `y`. */
export interface Label {
  x: number;
  y: number;
  /** Which way to move it if something is already there. */
  push: 'up' | 'down';
}

export const LABEL_WIDTH = 104;
const LINE = 17;

/** Moves labels up or down, never sideways, until none sits on another. */
export function spreadLabels<T extends Label & { lines: number }>(labels: T[]): T[] {
  const placed: T[] = [];
  for (const label of [...labels].sort((a, b) => a.x - b.x)) {
    let y = label.y;
    const step = label.push === 'up' ? -LINE / 2 : LINE / 2;
    const clashes = (other: T) =>
      Math.abs(other.x - label.x) < LABEL_WIDTH &&
      y < other.y + other.lines * LINE &&
      other.y < y + label.lines * LINE;
    while (placed.some(clashes)) {
      y += step;
    }
    placed.push({ ...label, y });
  }
  return placed;
}

/** A guess at how many lines a label takes once wrapped. */
export function linesFor(name: string, state: string): number {
  const wrapped = (text: string) => (text ? Math.ceil(text.length / 15) : 0);
  return wrapped(name) + wrapped(state);
}
