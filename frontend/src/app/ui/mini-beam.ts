import { Component, input } from '@angular/core';

import { FindingStatus } from './finding-status';

/** The shape of a finding's light, at row size. The status word stands beside it. */
@Component({
  selector: 'app-mini-beam',
  host: { 'aria-hidden': 'true', class: 'inline-block shrink-0' },
  template: `
    <svg width="60" height="14" viewBox="0 0 60 14" [attr.data-status]="status()">
      @switch (status()) {
        @case ('detected') {
          <path d="M0 6.2 60 1v12L0 7.8z" class="fill-beam-trace" opacity="0.5" />
        }
        @case ('needs_investigation') {
          <path d="M0 6.2 22 4.3v5.4L0 7.8z" class="fill-beam-trace" opacity="0.75" />
          <path d="M34 3.3 60 1v12l-26-2.3z" class="fill-beam-trace" opacity="0.4" />
        }
        @case ('validated') {
          <path d="M0 5 60 6v2L0 9z" class="fill-beam-trace" />
        }
        @case ('reproduced') {
          <path d="M0 5 60 6v2L0 9z" class="fill-beam-white" />
        }
        @case ('false_positive') {
          <path d="M0 6h34v2H0z" class="fill-beam-trace" opacity="0.8" />
          <path d="M34 7 46 1M34 7l15-3M34 7l15 3M34 7l12 6" class="stroke-fg-muted" fill="none" />
        }
      }
    </svg>
  `,
})
export class MiniBeam {
  readonly status = input.required<FindingStatus>();
}
