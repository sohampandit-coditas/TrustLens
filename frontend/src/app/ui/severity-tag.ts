import { Component, computed, input } from '@angular/core';

import { SEVERITY, Severity } from './finding-status';

const BARS: Record<Severity, number> = { critical: 4, high: 3, medium: 2, low: 1 };
const TONE: Record<Severity, string> = {
  critical: 'text-sev-critical',
  high: 'text-sev-high',
  medium: 'text-sev-medium',
  low: 'text-sev-low',
};

/** Severity has its own colours and a bar count; it never borrows a beam colour. */
@Component({
  selector: 'app-severity-tag',
  host: { class: 'inline-flex items-center gap-2 whitespace-nowrap' },
  template: `
    <svg width="16" height="12" viewBox="0 0 16 12" aria-hidden="true" [class]="tone()">
      @for (bar of [0, 1, 2, 3]; track bar) {
        <rect
          [attr.x]="bar * 4"
          [attr.y]="9 - bar * 3"
          width="3"
          [attr.height]="3 + bar * 3"
          fill="currentColor"
          [attr.opacity]="bar < bars() ? 1 : 0.25"
        />
      }
    </svg>
    <span>{{ word() }} severity</span>
  `,
})
export class SeverityTag {
  readonly severity = input.required<Severity>();
  protected readonly word = computed(() => SEVERITY[this.severity()]);
  protected readonly bars = computed(() => BARS[this.severity()]);
  protected readonly tone = computed(() => TONE[this.severity()]);
}
