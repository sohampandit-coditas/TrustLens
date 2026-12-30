/** Where the glass stands on each size of screen, measured from the words and buttons. */
import { Frame, Optics, REST, lensArcs, tunedGlass } from './optics';
import { BenchView, stageNames } from './view';

/**
 * Where the light falls down the page instead of crossing it. The same words as in styles.css.
 * A wide window stays wide when the browser is zoomed in.
 */
export const FALLS = '(width < 800px), (width < 1280px) and (max-aspect-ratio: 4/3)';
const LENSES_ACROSS = 600;

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Point {
  x: number;
  y: number;
}

export interface Plan {
  frame: Frame;
  optics: Optics;
  /** Height of the picture in CSS pixels. */
  height: number;
  /** In screen coordinates. */
  ball?: { x: number; y: number; r: number };
  lenses: { x: number; y: number; r: number; off: number; lit: boolean }[];
  /** Half the height of a lens. */
  half: number;
  /** Screen height of the polished floor, where there are no words below it. */
  floor?: number;
  /** How far along its path the light has got. */
  front: number;
  /** Where each stage's name goes: under its lens, or beside it when the light falls. */
  labels: Point[];
  upright: boolean;
}

export const EVERYWHERE = 6000;

export const onScreen = ({ ax, bx, x0, ay, by, y0 }: Frame, x: number, y: number): Point => ({
  x: ax * x + bx * y + x0,
  y: ay * x + by * y + y0,
});

/** Light leaves a button, splits in the ball and lands on `to`, or on the floor. */
export function ballPlan(
  size: { width: number; height: number; across: boolean },
  from: Box | null,
  to: Box | null,
  mirrored: boolean,
): Plan | null {
  const { width, height, across } = size;
  if (!from || (!across && !to && !mirrored)) {
    return null;
  }
  const middle = from.top + from.height / 2;
  let frame: Frame;
  let ball: { x: number; y: number; r: number };
  let wall: NonNullable<Optics['wall']>;
  let goal: (share: number) => number;
  let floor: number;

  if (across) {
    const way = mirrored ? -1 : 1;
    const x0 = mirrored ? from.left : from.left + from.width;
    floor = to ? to.top : Math.max(height - Math.min(84, height * 0.13), middle + 150);
    const r = clamp((floor - middle - 14) / (1 + REST), 60, mirrored ? 212 : 168);
    frame = { ax: way, bx: 0, x0, ay: 0, by: 1, y0: middle };
    ball = { x: r + 60, y: r * REST, r };
    const near = to ? to.left - x0 : ball.x + r + 70;
    const far = to ? near + to.width : (mirrored ? x0 : width - x0) + 150;
    wall = { axis: 'y', at: floor - middle, from: near - (to ? 0 : 90), to: to ? far : EVERYWHERE };
    goal = (share) => near + (far - near) * share;
  } else {
    const x0 = from.left + from.width - 28;
    const y0 = from.top + from.height;
    floor = to ? to.top : y0 + 340;
    const drop = Math.max(floor - y0, 120);
    const r = Math.min(drop * 0.26, (x0 - 8) / (1 + REST), 130);
    frame = { ax: 0, bx: -1, x0, ay: 1, by: 0, y0 };
    ball = { x: r + drop * 0.08, y: r * REST, r };
    const left = to ? to.left : -60;
    const right = to ? to.left + to.width : x0;
    wall = { axis: 'x', at: floor - y0, from: x0 - right, to: x0 - left };
    goal = (share) => x0 - (left + (right - left) * share);
  }
  const beam = Math.max(3.5, ball.r * 0.034);
  const centre = onScreen(frame, ball.x, ball.y);
  return {
    frame,
    height: to ? floor : Math.max(height, floor + Math.min(84, height * 0.13)),
    optics: {
      arcs: [{ ...ball, id: 0 }],
      wall,
      index: tunedGlass(ball, wall, goal),
      beam,
      cut: Math.min(2.6, (0.95 * (1 - REST) * ball.r) / beam),
      gain: beam * 11,
      sparkle: 1.5,
      stray: 0.12,
    },
    ball: { ...centre, r: ball.r },
    lenses: [],
    half: 0,
    floor: to ? undefined : floor,
    front: EVERYWHERE,
    labels: [],
    upright: !across,
  };
}

/** One lens for each stage. The light stops in the one that is working. */
export function lensPlan(
  size: { width: number; height: number },
  stage: Box | null,
  to: Box | null,
  view: BenchView,
): Plan | null {
  if (!stage || !stage.width || !stage.height) {
    return null;
  }
  const count = stageNames(view.checking).length;
  const across = stage.width >= LENSES_ACROSS;
  const gap = (across ? stage.width : stage.height) / count;
  const half = across
    ? Math.min(200, gap * 0.46, (stage.height - 76) / 2)
    : Math.min(92, gap * 0.44, stage.width * 0.24);
  const r = gap * 1.12;
  const lead = across ? stage.left + 10 : 0;
  const frame: Frame = across
    ? { ax: 1, bx: 0, x0: -10, ay: 0, by: 1, y0: stage.top + half + 4 }
    : { ax: 0, bx: -1, x0: stage.left + half, ay: 1, by: 0, y0: stage.top };
  const places = Array.from({ length: count }, (_, i) => lead + gap * (i + 0.5));
  const beam = half * 0.15;
  const waiting = view.outcome === 'ready' ? undefined : Math.min(view.done, count - 1);
  const thick = r - Math.sqrt(r * r - half * half);
  return {
    frame,
    height: Math.max(size.height, stage.top + stage.height),
    optics: {
      arcs: places.flatMap((x, id) => lensArcs(x, r, half, id)),
      wall: {
        axis: 'x',
        at: to && across ? to.left + 20 : EVERYWHERE,
        from: -half,
        to: half,
      },
      // Each lens gathers the light and the next one straightens it again.
      index: (colour) => 1 + r / gap + 0.11 - 0.22 * colour,
      beam,
      cut: 3,
      gain: beam * 2.9,
      sparkle: 0,
      stray: 0.05,
      stopAt: waiting,
    },
    lenses: places.map((x, id) => ({
      ...onScreen(frame, x, 0),
      r,
      off: Math.sqrt(r * r - half * half),
      lit: waiting === undefined || id <= waiting,
    })),
    half,
    front: waiting === undefined ? EVERYWHERE : places[waiting] + thick + 60,
    labels: places.map((x) => onScreen(frame, x, across ? half + 16 : -half - 20)),
    upright: !across,
  };
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(Math.max(value, low), high);
}
