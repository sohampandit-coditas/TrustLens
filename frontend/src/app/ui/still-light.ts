import { Component, inject } from '@angular/core';

import { Motion } from '../core/motion';

@Component({
  selector: 'app-still-light',
  template: `
    <button
      type="button"
      class="btn-quiet"
      [attr.aria-pressed]="motion.still()"
      [disabled]="motion.reducedMotion()"
      [title]="motion.reducedMotion() ? 'Your system asks for reduced motion' : ''"
      (click)="motion.toggle()"
    >
      Still light
    </button>
  `,
})
export class StillLight {
  protected readonly motion = inject(Motion);
}
