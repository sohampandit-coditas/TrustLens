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
  untracked,
  viewChild,
} from '@angular/core';

import { StatusMarker } from '../ui/status-marker';
import type { Anchors, BenchScene, FrameReport } from './scene';
import { ELEMENTS, Finding } from './state';

@Component({
  selector: 'app-bench-3d',
  imports: [StatusMarker],
  templateUrl: './bench-3d.html',
  host: { class: '@container block' },
})
export class Bench3d {
  readonly findings = input.required<Finding[]>();
  readonly selected = input<string | null>(null);
  readonly animate = input(true);
  readonly picked = output<string>();

  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly scene = signal<BenchScene | null>(null);

  protected readonly elements = ELEMENTS;
  protected readonly anchors = signal<Anchors | null>(null);
  protected readonly unavailable = signal(false);
  protected readonly narrow = signal(false);

  constructor() {
    let observer: ResizeObserver | null = null;
    let destroyed = false;
    inject(DestroyRef).onDestroy(() => {
      destroyed = true;
      observer?.disconnect();
      this.scene()?.dispose();
    });

    afterNextRender(async () => {
      // three.js is only downloaded when this view is first opened.
      const { BenchScene, NARROW } = await import('./scene');
      if (destroyed) {
        return;
      }
      const canvas = this.canvas().nativeElement;
      try {
        const scene = new BenchScene(canvas, (anchors) => this.anchors.set(anchors));
        observer = new ResizeObserver(() => {
          this.narrow.set(canvas.clientWidth < NARROW);
          scene.resize(canvas.clientWidth, canvas.clientHeight);
        });
        observer.observe(canvas);
        this.scene.set(scene);
      } catch {
        // No WebGL: the 2D view shows the same information.
        this.unavailable.set(true);
      }
    });

    effect(() => {
      const scene = this.scene();
      const findings = this.findings();
      const selected = this.selected();
      untracked(() => scene?.show(findings, selected, this.animate()));
    });
  }

  measure(seconds = 5): Promise<FrameReport> | null {
    return this.scene()?.measure(seconds) ?? null;
  }
}
