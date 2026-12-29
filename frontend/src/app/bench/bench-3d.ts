import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';

import { Motion } from '../core/motion';
import type { Anchors, BenchScene, FrameReport, SceneModel } from './scene';

/** The bench in 3D. It fills its box and frames itself inside the `frame` element. */
@Component({
  selector: 'app-bench-3d',
  templateUrl: './bench-3d.html',
  host: { class: 'block' },
})
export class Bench3d {
  readonly model = input.required<SceneModel>();
  /** The part of the canvas that no plate covers. */
  readonly frame = input.required<HTMLElement>();
  /** WebGL could not start; the caller shows the 2D bench. */
  readonly unavailable = output();

  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');
  private readonly scene = signal<BenchScene | null>(null);

  protected readonly anchors = signal<Anchors | null>(null);
  protected readonly labels = computed(() => {
    const anchors = this.anchors();
    return this.model().mounts.flatMap((mount) => {
      const at = anchors?.mounts[mount.id];
      return at ? [{ ...mount, ...at }] : [];
    });
  });

  constructor() {
    const motion = inject(Motion);
    let observer: ResizeObserver | null = null;
    let destroyed = false;
    inject(DestroyRef).onDestroy(() => {
      destroyed = true;
      observer?.disconnect();
      this.scene()?.dispose();
    });

    afterNextRender(async () => {
      // three.js is only downloaded when this view is first opened.
      const { BenchScene } = await import('./scene');
      if (destroyed) {
        return;
      }
      const canvas = this.canvas().nativeElement;
      try {
        const scene = new BenchScene(canvas, (anchors) => this.anchors.set(anchors));
        observer = new ResizeObserver(() => {
          const outer = canvas.getBoundingClientRect();
          const inner = this.frame().getBoundingClientRect();
          scene.resize(canvas.clientWidth, canvas.clientHeight, {
            top: inner.top - outer.top,
            right: outer.right - inner.right,
            bottom: outer.bottom - inner.bottom,
            left: inner.left - outer.left,
          });
        });
        observer.observe(canvas);
        observer.observe(this.frame());
        this.scene.set(scene);
      } catch {
        this.unavailable.emit();
      }
    });

    effect(() => {
      const scene = this.scene();
      const moving = motion.moving();
      untracked(() => scene?.setMoving(moving));
    });
    effect(() => {
      const scene = this.scene();
      const model = this.model();
      untracked(() => scene?.show(model));
    });
  }

  measure(seconds = 5): Promise<FrameReport> | null {
    return this.scene()?.measure(seconds) ?? null;
  }
}
