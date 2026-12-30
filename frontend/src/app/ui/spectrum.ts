import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  effect,
  inject,
  input,
  output,
  signal,
  viewChild,
} from '@angular/core';

import { BANDS, Level, Line, hue } from '../scene/spectrum';

/** How far from a line a press still picks it. */
const REACH = 14;
const REFLECTION = 32;

/** Every finding as one line of light. Decorative here: the same findings are listed as text. */
@Component({
  selector: 'app-spectrum',
  host: { class: 'spectrum', '[class.spectrum-large]': 'large()' },
  template: '<canvas #canvas aria-hidden="true" (click)="press($event)"></canvas>',
})
export class Spectrum {
  readonly lines = input<Line[]>([]);
  /** Bright lines, a reflection below, and lines that can be pressed. */
  readonly large = input(false);
  readonly level = input<Level | null>(null);
  readonly picked = input<Line | null>(null);
  readonly pick = output<Line>();

  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly size = signal({ width: 0, height: 0 });

  constructor() {
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const watcher = new ResizeObserver(([entry]) => {
        const { width, height } = entry.contentRect;
        this.size.set({ width, height });
      });
      watcher.observe(this.canvas().nativeElement);
      destroy.onDestroy(() => watcher.disconnect());
    });
    effect(() => this.paint());
  }

  protected press(event: MouseEvent): void {
    if (!this.large()) {
      return;
    }
    const { width } = this.size();
    const near = (line: Line) => Math.abs(line.x * width - event.offsetX);
    const [closest] = [...this.lines()].sort((a, b) => near(a) - near(b));
    if (closest && near(closest) <= REACH) {
      this.pick.emit(closest);
    }
  }

  private paint(): void {
    const { width, height } = this.size();
    const large = this.large();
    const level = this.level();
    const picked = this.picked();
    const lines = this.lines();
    const canvas = this.canvas().nativeElement;
    const context = width ? canvas.getContext('2d') : null;
    if (!context) {
      return;
    }
    const density = window.devicePixelRatio;
    canvas.width = Math.round(width * density);
    canvas.height = Math.round(height * density);
    context.scale(density, density);
    const bright = large ? height - REFLECTION : height;
    // On a narrow screen the lines stand closer, so each is thinner and glows less.
    const room = large ? Math.min(1, width / 1000) : 1;

    context.globalCompositeOperation = 'lighter';
    for (const band of BANDS) {
      for (let x = band.start * width; x < band.end * width; x += 2) {
        const share = (x / width - band.start) / (band.end - band.start);
        context.fillStyle = hue(
          band.from + (band.to - band.from) * share,
          0.09 * Math.sin(Math.PI * share),
        );
        context.fillRect(x, 0, 2, bright);
      }
    }
    for (const line of lines) {
      const chosen = line === picked;
      const lit = !level || level === line.level ? 1 : 0.5;
      const x = line.x * width;
      const halo = chosen ? 26 : large ? 10 : 5;
      const glow = context.createLinearGradient(x - halo, 0, x + halo, 0);
      glow.addColorStop(0, hue(line.nm, 0));
      glow.addColorStop(0.5, hue(line.nm, (large ? 0.32 * room : 0.2) * lit));
      glow.addColorStop(1, hue(line.nm, 0));
      context.fillStyle = glow;
      context.fillRect(x - halo, 0, halo * 2, bright);
      const core = chosen ? 3 : large ? Math.max(0.8, 1.6 * room) : 1;
      context.fillStyle = hue(line.nm, 0.95 * lit, lit === 1 ? 0.22 : 0);
      context.fillRect(x - core / 2, 0, core, bright);
    }

    if (large) {
      // The polished surface it stands on.
      context.globalCompositeOperation = 'source-over';
      context.save();
      context.setTransform(1, 0, 0, 1, 0, 0);
      const [w, edge, depth] = [canvas.width, bright * density, REFLECTION * density];
      context.scale(1, -1);
      context.globalAlpha = 0.42;
      context.drawImage(canvas, 0, edge - depth, w, depth, 0, -edge - depth, w, depth);
      context.restore();
      context.globalCompositeOperation = 'destination-out';
      const fade = context.createLinearGradient(0, bright, 0, height);
      fade.addColorStop(0, 'rgb(0 0 0 / 0)');
      fade.addColorStop(1, 'rgb(0 0 0 / 1)');
      context.fillStyle = fade;
      context.fillRect(0, bright, width, REFLECTION);
    }
  }
}
