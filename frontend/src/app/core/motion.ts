import { DOCUMENT, DestroyRef, Injectable, computed, effect, inject, signal } from '@angular/core';

const KEY = 'trustlens.still-light';

/** Whether light may move. The "Still light" choice is remembered on this device. */
@Injectable({ providedIn: 'root' })
export class Motion {
  private readonly document = inject(DOCUMENT);
  private readonly chosen = signal(localStorage.getItem(KEY) === 'on');
  private readonly reduced = signal(false);
  private readonly hidden = signal(this.document.hidden);

  readonly reducedMotion = this.reduced.asReadonly();
  /** True when the user or their system asks for light that does not move. */
  readonly still = computed(() => this.chosen() || this.reduced());
  /** True when moving light should be drawn right now. */
  readonly moving = computed(() => !this.still() && !this.hidden());

  constructor() {
    const media = window.matchMedia?.('(prefers-reduced-motion: reduce)');
    this.reduced.set(media?.matches ?? false);
    const preference = () => this.reduced.set(media.matches);
    const visibility = () => this.hidden.set(this.document.hidden);
    media?.addEventListener?.('change', preference);
    this.document.addEventListener('visibilitychange', visibility);
    inject(DestroyRef).onDestroy(() => {
      media?.removeEventListener?.('change', preference);
      this.document.removeEventListener('visibilitychange', visibility);
    });
    effect(() => this.document.documentElement.toggleAttribute('data-still', !this.moving()));
  }

  toggle(): void {
    this.chosen.update((on) => !on);
    localStorage.setItem(KEY, this.chosen() ? 'on' : 'off');
  }
}
