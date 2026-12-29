import { Injectable, signal } from '@angular/core';

import { Finding } from '../bench/state';

/** The findings of whatever is open, listed in the menu. A screen sets it and clears it. */
export interface FindingList {
  title: string;
  note: string;
  findings: Finding[];
  selected: string | null;
  select: (id: string) => void;
}

@Injectable({ providedIn: 'root' })
export class FindingMenu {
  readonly list = signal<FindingList | null>(null);
}
