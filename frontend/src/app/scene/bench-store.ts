import { Injectable, signal } from '@angular/core';

import { BenchView, HOME_VIEW } from './view';

/** What the screen in front wants the shared scene to show. */
@Injectable({ providedIn: 'root' })
export class BenchStore {
  readonly view = signal<BenchView>(HOME_VIEW);
  /** Out of focus and still, behind a report or a list. */
  readonly quiet = signal(false);
  /** The panel the light ends at. */
  readonly panel = signal<HTMLElement | null>(null);
}
