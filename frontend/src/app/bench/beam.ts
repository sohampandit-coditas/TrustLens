import { ELEMENTS, Finding } from './state';
import { ElementId } from './events';

/** Where source, the four lenses and sink sit along the bench, from 0 to 1. */
export const STATIONS = [0.04, 0.25, 0.43, 0.61, 0.79, 0.96] as const;

export type Light = 'scanner' | 'trace' | 'ai' | 'white';
export type Texture = 'diffuse' | 'sharp';

export const LIGHT_COLOR: Record<Light, string> = {
  scanner: '#45c4b0',
  trace: '#6aa5ff',
  ai: '#a890ff',
  white: '#ffffff',
};

export interface Segment {
  from: number;
  to: number;
  light: Light;
  texture: Texture;
  /** Sideways offset at each end, in beam widths; non-zero only while colours converge. */
  spread: [number, number];
}

export interface Beam {
  segments: Segment[];
  /** Where a refuted claim stops and scatters. */
  scatterAt: number | null;
}

const LIGHTS: Partial<Record<ElementId, Light>> = { trace: 'trace', ai: 'ai' };

function stationOf(element: ElementId): number {
  return ELEMENTS.findIndex((item) => item.id === element) + 1;
}

/** The shape of one finding's path. The 2D and 3D views both draw exactly this. */
export function beamFor(finding: Finding): Beam {
  if (finding.status === 'reproduced') {
    return reproducedBeam();
  }
  const sharp = finding.status === 'validated';
  const end = reachOf(finding);
  const gap = finding.status === 'needs_investigation' && finding.missing;
  const segments: Segment[] = [];
  let light: Light = 'scanner';

  for (let station = 0; station < end; station++) {
    const element = ELEMENTS[station - 1]?.id;
    if (element && finding.evidence.has(element)) {
      light = LIGHTS[element] ?? light;
    }
    let from: number = STATIONS[station];
    let to: number = STATIONS[station + 1];
    const texture = sharp ? 'sharp' : 'diffuse';
    // A break just before the lens that has nothing to show.
    if (gap && station + 1 === stationOf(gap)) {
      to = from + (to - from) * 0.45;
    } else if (gap && station === stationOf(gap)) {
      from = from + (to - from) * 0.45;
    }
    segments.push({ from, to, light, texture, spread: [0, 0] });
  }
  return { segments, scatterAt: finding.refutedAt ? STATIONS[end] : null };
}

/**
 * The last station the light gets to. A verdict covers the whole path; until one is given the
 * light goes only as far as something has added evidence.
 */
function reachOf(finding: Finding): number {
  if (finding.refutedAt) {
    return stationOf(finding.refutedAt);
  }
  if (finding.status !== 'detected') {
    return STATIONS.length - 1;
  }
  return Math.max(stationOf('scanner'), ...[...finding.evidence].map(stationOf));
}

/** Whether any light gets to the sink. */
export function reachesSink(finding: Finding): boolean {
  return beamFor(finding).segments.some((segment) => segment.to === STATIONS[STATIONS.length - 1]);
}

/** Scanner, trace and AI light travel apart and recombine at verification. */
function reproducedBeam(): Beam {
  const meet = STATIONS[stationOf('verify')];
  const threads = (['scanner', 'trace', 'ai'] as const).map((light, index): Segment => ({
    from: STATIONS[0],
    to: meet,
    light,
    texture: 'sharp',
    spread: [index - 1, 0],
  }));
  const white: Segment = {
    from: meet,
    to: STATIONS[STATIONS.length - 1],
    light: 'white',
    texture: 'sharp',
    spread: [0, 0],
  };
  return { segments: [...threads, white], scatterAt: null };
}
