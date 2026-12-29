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
import { reachesSink } from './beam';
import { Label, linesFor, spreadLabels } from './labels';
import { Mount } from './mounts';
import type { Anchors, BenchScene, FrameReport, SceneModel } from './scene';

type Placed = Mount & Label & { lines: number; stem: number };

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
    const wanted = this.model().mounts.flatMap((mount): Placed[] => {
      const at = anchors?.mounts[mount.id];
      if (!at) {
        return [];
      }
      const lines = linesFor(mount.label, mount.state);
      // Back-row labels stand over their lens; front-row labels hang below the rail.
      return mount.row === 'back'
        ? [{ ...mount, x: at.x, y: at.y - lines * 17, lines, push: 'up', stem: at.stem }]
        : [{ ...mount, x: at.x, y: at.y + 4, lines, push: 'down', stem: at.stem }];
    });
    // The lamp's label takes part too, so no name lands on it.
    const finding = this.model().finding;
    if (anchors && finding) {
      const state = finding.source.what;
      const lines = linesFor('Source', state);
      wanted.push({
        id: 'lamp',
        label: 'Source',
        state,
        row: 'front',
        light: 'done',
        x: anchors.lamp.x,
        y: anchors.lamp.y + 4,
        lines,
        push: 'down',
        stem: anchors.source.y + 14,
      });
    }
    return spreadLabels(wanted);
  });

  protected readonly reachesSink = computed(() => {
    const finding = this.model().finding;
    return !!finding && reachesSink(finding);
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
