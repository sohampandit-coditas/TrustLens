import { Component, computed, input, output } from '@angular/core';

import { SeverityTag } from '../ui/severity-tag';
import { StatusMarker } from '../ui/status-marker';
import { LIGHT_COLOR, STATIONS, Segment, beamFor } from './beam';
import { ELEMENTS, Finding } from './state';

const WIDTH = 600;
const MIDDLE = 28;
const SPREAD = 11;
const SCATTER = [
  [26, -22],
  [34, -8],
  [30, 10],
  [20, 22],
];

/** The bench seen from above: one lane per finding, drawn in SVG. */
@Component({
  selector: 'app-bench-2d',
  imports: [SeverityTag, StatusMarker],
  templateUrl: './bench-2d.html',
})
export class Bench2d {
  readonly findings = input.required<Finding[]>();
  readonly selected = input<string | null>(null);
  readonly picked = output<string>();

  protected readonly width = WIDTH;
  protected readonly elements = ELEMENTS.map((element, index) => ({
    ...element,
    x: STATIONS[index + 1] * WIDTH,
    percent: STATIONS[index + 1] * 100,
  }));
  protected readonly ends = [STATIONS[0] * WIDTH, STATIONS[STATIONS.length - 1] * WIDTH];

  protected readonly lanes = computed(() =>
    this.findings().map((finding) => {
      const beam = beamFor(finding);
      const scatter = beam.scatterAt === null ? null : beam.scatterAt * WIDTH;
      return {
        finding,
        lines: beam.segments.map(line),
        rays: scatter === null ? [] : SCATTER.map(([x, y]) => `M${scatter} ${MIDDLE}l${x} ${y}`),
      };
    }),
  );
}

function line(segment: Segment) {
  return {
    d: `M${segment.from * WIDTH} ${MIDDLE + segment.spread[0] * SPREAD}L${segment.to * WIDTH} ${MIDDLE + segment.spread[1] * SPREAD}`,
    color: LIGHT_COLOR[segment.light],
    diffuse: segment.texture === 'diffuse',
  };
}
