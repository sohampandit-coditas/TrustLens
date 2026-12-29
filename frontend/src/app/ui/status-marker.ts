import { Component, computed, input } from '@angular/core';

import { FindingStatus, STATUS } from './finding-status';

/** One shape per state, so colour is never needed to tell them apart. */
@Component({
  selector: 'app-status-marker',
  host: { class: 'inline-flex items-center gap-2 whitespace-nowrap' },
  template: `
    <svg
      width="18"
      height="18"
      viewBox="0 0 18 18"
      fill="none"
      stroke="currentColor"
      stroke-width="1.75"
      aria-hidden="true"
      [attr.data-status]="status()"
    >
      @switch (status()) {
        @case ('detected') {
          <circle cx="9" cy="9" r="6" />
        }
        @case ('needs_investigation') {
          <circle cx="9" cy="9" r="6" />
          <path d="M9 3a6 6 0 0 0 0 12z" fill="currentColor" />
        }
        @case ('validated') {
          <circle cx="9" cy="9" r="6.5" fill="currentColor" />
        }
        @case ('reproduced') {
          <circle cx="9" cy="9" r="4" fill="currentColor" />
          <circle cx="9" cy="9" r="6.5" />
          <path d="M9 0v4M9 14v4M0 9h4M14 9h4" />
        }
        @case ('false_positive') {
          <circle cx="9" cy="9" r="6" />
          <path d="M2 16 16 2" />
        }
      }
    </svg>
    <span [class.sr-only]="wordHidden()">{{ word() }}</span>
  `,
})
export class StatusMarker {
  readonly status = input.required<FindingStatus>();
  /** Keeps the word for screen readers where the bench has no room to draw it. */
  readonly wordHidden = input(false);
  protected readonly word = computed(() => STATUS[this.status()].label);
}
