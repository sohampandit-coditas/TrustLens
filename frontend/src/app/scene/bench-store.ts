import { Injectable, signal } from '@angular/core';

import { BALL, BenchView } from './view';

/** What the screen in front wants the shared light to show. */
@Injectable({ providedIn: 'root' })
export class BenchStore {
  readonly view = signal<BenchView>(BALL);
  /** No light: behind a report, which has its own, or under a conversation. */
  readonly quiet = signal(false);
  /** Under a conversation: the light waits, because nobody sees it. */
  readonly covered = signal(false);
  /** The button the light leaves. */
  readonly from = signal<HTMLElement | null>(null);
  /** What it lands on: a spectrum, or the panel with a result. */
  readonly to = signal<HTMLElement | null>(null);

  reset(): void {
    this.view.set(BALL);
    this.quiet.set(false);
    this.from.set(null);
    this.to.set(null);
  }
}
