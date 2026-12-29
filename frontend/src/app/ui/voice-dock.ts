import { Component, signal } from '@angular/core';

/**
 * Where voice will live on every screen. It says plainly that it cannot listen yet, and
 * it never asks for the microphone.
 */
@Component({
  selector: 'app-voice-dock',
  host: { class: 'block' },
  template: `
    <button
      type="button"
      class="flex w-full items-center gap-3 text-left text-fg-secondary"
      aria-controls="voice-note"
      [attr.aria-expanded]="open()"
      (click)="open.set(!open())"
    >
      <span class="voice-orb" aria-hidden="true">
        <svg width="18" height="18" fill="none" stroke="#fff" stroke-width="1.6">
          <rect x="6.5" y="1.5" width="5" height="9" rx="2.5" />
          <path d="M3.5 8.5a5.5 5.5 0 0 0 11 0M9 14v2.5" stroke-linecap="round" />
        </svg>
      </span>
      Ask about this screen
    </button>
    <p id="voice-note" class="mt-2 text-sm text-fg-secondary" [hidden]="!open()">
      Voice is not built yet, so nothing is recorded. It is step 12 of the roadmap.
    </p>
  `,
})
export class VoiceDock {
  protected readonly open = signal(false);
}
