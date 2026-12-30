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

import { BenchStore } from './bench-store';
import type { BenchScene, Point } from './bench-scene';
import { stageNames } from './view';

/** The scene behind every screen. The words under the lenses are HTML, so they stay sharp. */
@Component({
  selector: 'app-bench',
  templateUrl: './bench.html',
  host: { '[class.bench-quiet]': 'store.quiet()' },
})
export class Bench {
  protected readonly store = inject(BenchStore);
  private readonly host = viewChild.required<ElementRef<HTMLElement>>('host');
  private readonly labels = viewChildren<ElementRef<HTMLElement>>('label');

  protected readonly unavailable = signal(false);
  private readonly scene = signal<BenchScene | null>(null);
  private first = true;

  protected readonly stages = computed(() => {
    const { mode, done, outcome, checking } = this.store.view();
    return stageNames(checking).map((name, index) => {
      const finished = mode === 'live' && index < done;
      const current = mode === 'live' && index === done && outcome === 'running';
      return { name, finished, current, state: finished ? 'Done' : current ? 'Now' : '' };
    });
  });

  constructor() {
    const destroy = inject(DestroyRef);
    let gone = false;
    const resize = () => this.scene()?.resize();
    window.addEventListener('resize', resize);
    destroy.onDestroy(() => {
      gone = true;
      window.removeEventListener('resize', resize);
      this.scene()?.dispose();
    });

    afterNextRender(async () => {
      try {
        // Three.js is large, so the words and fields do not wait for it.
        const { BenchScene } = await import('./bench-scene');
        if (!gone) {
          this.scene.set(new BenchScene(this.host().nativeElement, (at) => this.place(at)));
        }
      } catch {
        this.unavailable.set(true);
      }
    });

    effect(() => {
      const view = this.store.view();
      const panel = this.store.panel();
      const scene = this.scene();
      if (scene) {
        scene.panel = panel;
        scene.show(view, this.first && !view.entrance);
        this.first = view.mode === 'home';
      }
    });
  }

  private place(points: Point[]): void {
    this.labels().forEach((label, index) => {
      const point = points[index];
      if (!point) {
        return;
      }
      const { x, y } = point;
      label.nativeElement.style.transform = `translate(${x.toFixed(1)}px, ${(y + 12).toFixed(1)}px) translateX(-50%)`;
    });
  }
}
