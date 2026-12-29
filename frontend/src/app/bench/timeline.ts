import { Component, computed, input, output } from '@angular/core';

import { STATUS } from '../ui/finding-status';
import { InvestigationEvent } from './events';
import { clockTime } from './time';

const MIDDLE = 30;
/** Half the width of the beam: how uncertain the finding was. */
const WIDE = 20;
const NARROW = 2;

interface Stretch {
  from: number;
  to: number;
  start: number;
  end: number;
  white: boolean;
  faint: boolean;
}

/** An engraved scale of the investigation: scans, the finding's certainty and its turns. */
@Component({
  selector: 'app-timeline',
  host: { class: 'block' },
  templateUrl: './timeline.html',
})
export class Timeline {
  readonly events = input.required<readonly InvestigationEvent[]>();
  /** How many events have happened. */
  readonly count = input.required<number>();
  readonly min = input(0);
  readonly finding = input<string | null>(null);
  readonly seek = output<number>();

  protected readonly middle = MIDDLE;

  /** Pointing at the scale goes to what had happened by that moment. */
  protected point(event: PointerEvent, scale: HTMLElement): void {
    const box = scale.getBoundingClientRect();
    const seconds = ((event.clientX - box.left) / box.width) * this.length();
    const count = this.times().filter((time) => time <= seconds).length;
    this.seek.emit(Math.max(this.min(), count));
  }

  protected drag(event: PointerEvent, scale: HTMLElement): void {
    if (event.buttons === 1) {
      this.point(event, scale);
    }
  }

  /** Events without a time are spaced evenly, so the scale still reads in order. */
  private readonly times = computed(() =>
    this.events().map((event, index) => event.at ?? index * 8),
  );
  private readonly length = computed(() =>
    Math.max(60, Math.ceil((this.times().at(-1) ?? 0) / 60) * 60),
  );
  private readonly x = (seconds: number) => (seconds / this.length()) * 100;

  protected readonly now = computed(() => this.x(this.times()[this.count() - 1] ?? 0));

  protected readonly scans = computed(() =>
    this.events()
      .slice(0, this.count())
      .flatMap((event) => (event.kind === 'scan_ran' ? [event] : []))
      .map((scan, row) => {
        const from = this.x(scan.at ?? 0);
        return { tool: scan.tool, x: from, width: this.x(scan.until) - from, y: 16 + row * 7 };
      }),
  );

  private readonly history = computed(() =>
    this.events()
      .slice(0, this.count())
      .map((event, index) => ({ event, x: this.x(this.times()[index]) }))
      .filter(({ event }) => 'finding' in event && event.finding === this.finding()),
  );

  protected readonly stretches = computed(() => {
    const stretches: Stretch[] = [];
    let width = 0;
    let white = false;
    let faint = false;
    let from = 0;
    const close = (to: number, next: number) => {
      if (width) {
        stretches.push({ from: from * 10, to: to * 10, start: width, end: next, white, faint });
      }
      width = next;
      from = to;
    };
    for (const { event, x } of this.history()) {
      if (event.kind === 'finding_opened') {
        close(x, WIDE);
      } else if (event.kind === 'evidence_missing') {
        close(x, width);
        faint = true;
      } else if (event.kind === 'status_changed') {
        const sharp = event.status === 'validated' || event.status === 'reproduced';
        const next = sharp ? NARROW : event.status === 'false_positive' ? 0 : WIDE;
        // A sharpening beam narrows into the moment it was decided.
        close(x, next);
        white = event.status === 'reproduced';
        faint = event.status === 'needs_investigation';
      }
    }
    close(this.now() > from ? this.now() : from, width);
    return stretches.map((stretch) => ({
      ...stretch,
      d: `M${stretch.from} ${MIDDLE - stretch.start}L${stretch.to} ${MIDDLE - stretch.end}L${stretch.to} ${MIDDLE + stretch.end}L${stretch.from} ${MIDDLE + stretch.start}Z`,
    }));
  });

  protected readonly marks = computed(() => {
    const marks = this.history().flatMap(({ event, x }) => {
      if (event.kind === 'finding_opened') {
        return [{ x, label: 'Detected' }];
      }
      if (event.kind === 'challenged') {
        return [{ x, label: 'Challenged' }];
      }
      return event.kind === 'status_changed' ? [{ x, label: STATUS[event.status].label }] : [];
    });
    // Labels that would sit on top of one another are left to the ticks.
    let clear = 120;
    return marks
      .reverse()
      .map((mark) => {
        const shown = clear - mark.x > 14;
        clear = shown ? mark.x : clear;
        return { ...mark, label: shown ? mark.label : '' };
      })
      .reverse();
  });

  protected readonly ticks = computed(() => {
    const step = this.length() / 60;
    return Array.from({ length: 61 }, (_, index) => {
      const major = index % 10 === 0;
      return {
        x: this.x(index * step),
        height: major ? 12 : index % 5 === 0 ? 8 : 4,
        label: major ? clockTime(index * step) : '',
      };
    });
  });
}
