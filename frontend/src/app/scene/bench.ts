import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  signal,
  viewChild,
  viewChildren,
} from '@angular/core';

import { Motion } from '../core/motion';
import type { BenchScene } from './bench-scene';
import { BenchStore } from './bench-store';
import type { Point } from './layout';
import { stageNames } from './view';

/** The light behind every screen. The names of the stages are HTML, so they stay sharp. */
@Component({
  selector: 'app-bench',
  templateUrl: './bench.html',
  host: { '[class.bench-quiet]': 'store.quiet()' },
})
export class Bench {
  protected readonly store = inject(BenchStore);
  private readonly motion = inject(Motion);
  private readonly host = viewChild.required<ElementRef<HTMLElement>>('host');
  private readonly labels = viewChildren<ElementRef<HTMLElement>>('label');

  protected readonly unavailable = signal(false);
  protected readonly upright = signal(false);
  private readonly points = signal<Point[]>([]);
  /** The names wait until there are lenses to stand beside. */
  protected readonly placed = computed(() => this.points().length > 0);
  private readonly scene = signal<BenchScene | null>(null);

  protected readonly stages = computed(() => {
    const { done, outcome, checking } = this.store.view();
    return stageNames(checking).map((name, index) => {
      const finished = index < done;
      const current = index === done && outcome === 'running';
      return {
        name,
        finished,
        current,
        state: finished ? 'Done' : current ? 'Now' : outcome === 'running' ? 'Next' : '',
      };
    });
  });

  constructor() {
    const destroy = inject(DestroyRef);
    let gone = false;
    destroy.onDestroy(() => {
      gone = true;
      this.scene()?.dispose();
    });

    afterNextRender(async () => {
      try {
        // The words and fields do not wait for the light.
        const { BenchScene } = await import('./bench-scene');
        if (!gone) {
          this.scene.set(
            new BenchScene(this.host().nativeElement, (points, upright) => {
              this.upright.set(upright);
              this.points.set(points);
            }),
          );
        }
      } catch {
        this.unavailable.set(true);
      }
    });

    effect(() => {
      const view = this.store.view();
      const from = this.store.from();
      const to = this.store.to();
      const moving =
        this.motion.moving() && !view.held && !this.store.quiet() && !this.store.covered();
      this.scene()?.show({ view, moving, from, to });
    });

    effect(() => {
      const points = this.points();
      this.labels().forEach((label, index) => {
        const point = points[index];
        if (point) {
          label.nativeElement.style.left = `${Math.round(point.x)}px`;
          label.nativeElement.style.top = `${Math.round(point.y)}px`;
        }
      });
    });
  }
}
