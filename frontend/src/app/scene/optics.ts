/**
 * Light through glass, in a plane. Every surface is part of a circle, a ray has one wavelength,
 * and Snell's and Fresnel's laws do the rest. No drawing happens here.
 *
 * All of it works in its own coordinates: light leaves (0, 0) and travels along +x. A `Frame`
 * places that on the screen, so one arrangement serves a wide window, a mirrored one and a phone
 * where the light falls downwards.
 */
import { FIRST, LAST, across, rayColour } from './spectrum';

export interface Frame {
  /** Screen x = ax * x + bx * y + x0, and the same for y. */
  ax: number;
  bx: number;
  x0: number;
  ay: number;
  by: number;
  y0: number;
}

interface Arc {
  x: number;
  y: number;
  r: number;
  /** Which piece of glass it belongs to. */
  id: number;
  /** For a lens: only the part inside this other circle is glass. */
  within?: Arc;
}

export interface Optics {
  arcs: Arc[];
  /**
   * Light ends on this line: x = at, or y = at. With `from` and `to`, light that would end
   * anywhere else is not drawn on its way there, so none of it runs into words.
   */
  wall?: { axis: 'x' | 'y'; at: number; from?: number; to?: number };
  /** Refractive index for a colour, from 0 (violet) to 1 (red). */
  index: (colour: number) => number;
  /** Half-width of the beam, and how wide its soft edge is. */
  beam: number;
  cut: number;
  gain: number;
  /** Reflections inside the glass, against real glass. */
  sparkle: number;
  /** How much of the light that has bounced inside is kept once it leaves the glass. */
  stray: number;
  /** The glass that holds the light for now. */
  stopAt?: number;
}

export const REST = 0.84;
const BOUNCES = 9;
/** Numbers for each corner of a line: x, y, red, green, blue. */
export const STRIDE = 5;

/** Where a ray of this index lands on the wall after crossing the ball, bouncing nowhere. */
export function landing(
  ball: { x: number; y: number; r: number },
  wall: NonNullable<Optics['wall']>,
  index: number,
): number {
  const h = -ball.y;
  const { r } = ball;
  const x = -Math.sqrt(r * r - h * h);
  const nx = x / r;
  const ny = h / r;
  const f = -nx / index - Math.sqrt(1 - (1 - nx * nx) / (index * index));
  const dx = 1 / index + f * nx;
  const dy = f * ny;
  const t = -2 * (x * dx + h * dy);
  const outX = x + dx * t;
  const outY = h + dy * t;
  const mx = -outX / r;
  const my = -outY / r;
  const cos = -(mx * dx + my * dy);
  const g = index * cos - Math.sqrt(Math.max(0, 1 - index * index * (1 - cos * cos)));
  const ex = index * dx + g * mx;
  const ey = index * dy + g * my;
  if (wall.axis === 'y') {
    return ey > 0 ? ball.x + outX + (ex * (wall.at - ball.y - outY)) / ey : Infinity;
  }
  return ex > 0 ? ball.y + outY + (ey * (wall.at - ball.x - outX)) / ex : Infinity;
}

/**
 * Picks the glass so that every colour lands on its own band. `goal` gives the place on the
 * wall for a position across the spectrum.
 */
export function tunedGlass(
  ball: { x: number; y: number; r: number },
  wall: NonNullable<Optics['wall']>,
  goal: (across: number) => number,
): (colour: number) => number {
  const steps = 96;
  const table: number[] = [];
  for (let i = 0; i <= steps; i++) {
    const target = goal(across(FIRST + ((LAST - FIRST) * i) / steps));
    let low = 1.004;
    let high = 3.2;
    for (let j = 0; j < 40; j++) {
      const middle = (low + high) / 2;
      const at = landing(ball, wall, middle);
      // Denser glass bends more: nearer along the floor, further along an upright wall.
      if (wall.axis === 'y' ? at > target : at < target) {
        low = middle;
      } else {
        high = middle;
      }
    }
    table.push(low);
  }
  return (colour) => {
    const at = Math.min(colour, 0.99999) * steps;
    const i = Math.floor(at);
    return table[i] + (table[i + 1] - table[i]) * (at - i);
  };
}

/** The two faces of a lens standing at `x`, with `half` its half-height. */
export function lensArcs(x: number, r: number, half: number, id: number): Arc[] {
  const off = Math.sqrt(r * r - half * half);
  const front: Arc = { x: x + off, y: 0, r, id };
  const back: Arc = { x: x - off, y: 0, r, id };
  front.within = back;
  back.within = front;
  return [front, back];
}

/** Two numbers for the nth ray that fill a square evenly, without the gaps chance leaves. */
const EVENLY = [0.7548776662466927, 0.5698402909980532] as const;

/** A small, fast generator. The same seed gives the same rays, so moving light never flickers. */
function random(seed: number): () => number {
  let state = Math.imul(seed + 1, 2654435761) >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const COLOURS = Array.from({ length: 256 }, (_, i) =>
  rayColour(FIRST + ((LAST - FIRST) * (i + 0.5)) / 256),
);

/** The most numbers `trace` can write for this many rays. */
export const roomFor = (rays: number): number => rays * (BOUNCES + 1) * 2 * STRIDE;

/** Follows `rays` rays and writes their paths as lines. Returns how many numbers it wrote. */
export function trace(
  optics: Optics,
  frame: Frame,
  rays: number,
  seed: number,
  out: Float32Array,
): number {
  const { arcs, wall, stopAt } = optics;
  const next = random(seed);
  let n = 0;
  for (let i = 0; i < rays; i++) {
    const nth = seed * rays + i + 0.5;
    // A little chance hides the pattern that perfect order would draw.
    const colour = (nth * EVENLY[0] + next() * 0.03) % 1;
    const index = optics.index(colour);
    const tint = COLOURS[Math.min(255, Math.floor(colour * 256))];
    const offset = (((nth * EVENLY[1] + next() * 0.03) % 1) * 2 - 1) * optics.cut;
    let x = 0;
    let y = offset * optics.beam;
    let dx = 1;
    let dy = 0;
    // Brightest in the middle of the beam, softer towards its edges.
    let power = (optics.gain / rays) * 0.8 * optics.cut * Math.exp(-0.5 * offset * offset);
    let bounced = false;

    for (let k = 0; k <= BOUNCES; k++) {
      let t = 4000;
      let nx = 0;
      let ny = 0;
      let id = -1;
      for (const arc of arcs) {
        const ox = x - arc.x;
        const oy = y - arc.y;
        const b = ox * dx + oy * dy;
        const q = b * b - (ox * ox + oy * oy - arc.r * arc.r);
        if (q <= 0) {
          continue;
        }
        const root = Math.sqrt(q);
        for (let side = -1; side <= 1; side += 2) {
          const at = -b + side * root;
          if (at < 1e-3 || at >= t) {
            continue;
          }
          const hx = x + dx * at;
          const hy = y + dy * at;
          const other = arc.within;
          if (other && (hx - other.x) ** 2 + (hy - other.y) ** 2 > other.r * other.r) {
            continue;
          }
          t = at;
          nx = (hx - arc.x) / arc.r;
          ny = (hy - arc.y) / arc.r;
          id = arc.id;
          break;
        }
      }
      let ends = id < 0;
      let landed = false;
      if (wall) {
        const towards = wall.axis === 'x' ? dx : dy;
        const to = (wall.at - (wall.axis === 'x' ? x : y)) / towards;
        if (towards > 0 && to < t) {
          t = Math.max(to, 0);
          ends = landed = true;
        }
      }
      const x2 = x + dx * t;
      const y2 = y + dy * t;
      if (ends && wall?.from !== undefined) {
        const place = wall.axis === 'x' ? y2 : x2;
        if (!landed || place < wall.from || place > wall.to!) {
          break;
        }
      }
      const sdx = frame.ax * dx + frame.bx * dy;
      const sdy = frame.ay * dx + frame.by * dy;
      // A slanted line covers fewer pixels for its length, so each one has to be brighter.
      const light = power / Math.max(Math.abs(sdx), Math.abs(sdy));
      out[n++] = frame.ax * x + frame.bx * y + frame.x0;
      out[n++] = frame.ay * x + frame.by * y + frame.y0;
      out[n++] = tint[0] * light;
      out[n++] = tint[1] * light;
      out[n++] = tint[2] * light;
      out[n++] = frame.ax * x2 + frame.bx * y2 + frame.x0;
      out[n++] = frame.ay * x2 + frame.by * y2 + frame.y0;
      out[n++] = tint[0] * light;
      out[n++] = tint[1] * light;
      out[n++] = tint[2] * light;
      if (ends) {
        break;
      }

      const inside = nx * dx + ny * dy > 0;
      if (inside) {
        nx = -nx;
        ny = -ny;
      }
      const held = stopAt === id && inside;
      if (held && next() < 0.55) {
        break;
      }
      const eta = inside ? index : 1 / index;
      const cos = -(nx * dx + ny * dy);
      const k2 = 1 - eta * eta * (1 - cos * cos);
      let reflected = 1;
      if (k2 > 0 && !held) {
        const cost = Math.sqrt(k2);
        const n1 = inside ? index : 1;
        const n2 = inside ? 1 : index;
        const rs = (n1 * cos - n2 * cost) / (n1 * cos + n2 * cost);
        const rp = (n1 * cost - n2 * cos) / (n1 * cost + n2 * cos);
        // Hardly any glare outside, where words are.
        reflected = 0.5 * (rs * rs + rp * rp) * (inside ? optics.sparkle : 0.05);
      }
      if (next() < reflected) {
        dx += 2 * cos * nx;
        dy += 2 * cos * ny;
        if (inside) {
          bounced = true;
        } else {
          power *= optics.stray;
        }
      } else {
        if (inside && bounced) {
          power *= optics.stray;
          bounced = false;
        }
        const f = eta * cos - Math.sqrt(k2);
        dx = eta * dx + f * nx;
        dy = eta * dy + f * ny;
      }
      const length = Math.hypot(dx, dy);
      dx /= length;
      dy /= length;
      x = x2 + dx * 0.01;
      y = y2 + dy * 0.01;
    }
  }
  return n;
}
