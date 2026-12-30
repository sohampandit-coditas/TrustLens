import {
  Frame,
  Optics,
  REST,
  STRIDE,
  landing,
  lensArcs,
  roomFor,
  trace,
  tunedGlass,
} from './optics';
import { BANDS } from './spectrum';

const STRAIGHT: Frame = { ax: 1, bx: 0, x0: 0, ay: 0, by: 1, y0: 0 };
const GLASS = { stray: 0.1, sparkle: 1, gain: 1, beam: 1, cut: 2 };

describe('the ball', () => {
  const cases = [
    {
      name: 'a wide window',
      ball: { x: 214, y: 142 * REST, r: 142 },
      wall: { axis: 'y', at: 300 } as const,
      goal: (x: number) => 460 + 400 * x,
    },
    {
      name: 'a phone, where the light falls',
      ball: { x: 105, y: 77 * REST, r: 77 },
      wall: { axis: 'x', at: 320 } as const,
      goal: (x: number) => 335 - 330 * x,
    },
  ];

  for (const { name, ball, wall, goal } of cases) {
    it(`sends each colour to its own band in ${name}`, () => {
      const index = tunedGlass(ball, wall, goal);
      for (const band of BANDS) {
        const colour = ((band.from + band.to) / 2 - 405) / (690 - 405);
        const at = landing(ball, wall, index(colour));
        const [a, b] = [goal(band.start), goal(band.end)].sort((x, y) => x - y);
        expect(at).toBeGreaterThan(a);
        expect(at).toBeLessThan(b);
      }
    });
  }
});

describe('trace', () => {
  const lens = (stopAt?: number): Optics => ({
    ...GLASS,
    stopAt,
    index: () => 1.5,
    arcs: lensArcs(100, 120, 50, 0),
    wall: { axis: 'x', at: 400 },
  });
  const furthest = (optics: Optics) => {
    const out = new Float32Array(roomFor(200));
    const used = trace(optics, STRAIGHT, 200, 1, out);
    let x = 0;
    for (let i = 0; i < used; i += STRIDE) {
      x = Math.max(x, out[i]);
    }
    return x;
  };

  it('ends at the wall', () => expect(furthest(lens())).toBeCloseTo(400, 0));

  it('goes no further than the lens that is working', () =>
    expect(furthest(lens(0))).toBeLessThan(115));

  it('draws no light that would land outside its place', () => {
    const wall = { axis: 'x', at: 400, from: -8, to: 8 } as const;
    const out = new Float32Array(roomFor(400));
    const used = trace({ ...lens(), beam: 12, wall }, STRAIGHT, 400, 1, out);
    const landed: number[] = [];
    for (let i = STRIDE; i < used; i += 2 * STRIDE) {
      if (out[i] > 399) {
        landed.push(Math.abs(out[i + 1]));
      }
    }
    expect(landed.length).toBeGreaterThan(20);
    expect(Math.max(...landed)).toBeLessThanOrEqual(8);
  });

  it('gives the same rays for the same seed, so moving light does not flicker', () => {
    const [a, b] = [0, 1].map(() => {
      const out = new Float32Array(roomFor(50));
      trace(lens(), STRAIGHT, 50, 7, out);
      return out;
    });
    expect(a).toEqual(b);
  });
});
