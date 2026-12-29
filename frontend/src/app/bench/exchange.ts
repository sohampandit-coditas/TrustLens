import { Component, computed, input } from '@angular/core';

import { STATUS } from '../ui/finding-status';
import { LIGHT_COLOR } from './beam';
import { BenchEvent, ElementId } from './events';
import { Mount } from './mounts';
import { clockTime } from './time';

type Shape = 'claim' | 'gap' | 'challenge' | 'answer' | 'verdict';

interface Entry {
  who: string;
  text: string;
  at: string;
  shape: Shape;
  color: string;
}

const NEUTRAL = '#9fb0c4';
const COLOR: Record<ElementId, string> = {
  scanner: LIGHT_COLOR.scanner,
  trace: LIGHT_COLOR.trace,
  ai: LIGHT_COLOR.ai,
  verify: NEUTRAL,
};

/** What was said and done about one finding, with the argument drawn as light beside it. */
@Component({
  selector: 'app-exchange',
  template: `
    <ol aria-label="Events for this finding">
      @for (entry of entries(); track $index) {
        <li class="grid grid-cols-[28px_1fr] gap-x-3">
          <svg
            class="h-full w-7"
            viewBox="0 0 28 64"
            preserveAspectRatio="none"
            aria-hidden="true"
            [attr.data-shape]="entry.shape"
          >
            @switch (entry.shape) {
              @case ('claim') {
                <path d="M14 8 4 64h20z" [attr.fill]="entry.color" opacity="0.55" />
              }
              @case ('gap') {
                <path
                  d="M11 8 8 26h12l-3-18zM7 44 5 64h18l-2-20z"
                  [attr.fill]="entry.color"
                  opacity="0.4"
                />
              }
              @case ('challenge') {
                <path d="M8 16 9 64h10l1-48z" [attr.fill]="entry.color" opacity="0.2" />
                <rect x="0" y="8" width="28" height="6" fill="#e8ecf0" />
              }
              @case ('answer') {
                <path d="M9 8l3.6 56h2.8L19 8z" [attr.fill]="entry.color" />
              }
              @case ('verdict') {
                <path d="M13 0h2v12h-2z" [attr.fill]="entry.color" />
                <ellipse cx="14" cy="16" rx="8" ry="7" fill="#f1f3f5" />
              }
            }
          </svg>
          <div class="pb-4">
            <p class="flex items-baseline justify-between gap-3">
              <span class="font-medium">{{ entry.who }}</span>
              <span class="text-sm text-fg-muted">{{ entry.at }}</span>
            </p>
            <p class="text-fg-secondary">{{ entry.text }}</p>
          </div>
        </li>
      }
    </ol>
  `,
})
export class Exchange {
  /** The events about one finding, oldest first. */
  readonly events = input.required<readonly BenchEvent[]>();
  readonly mounts = input.required<readonly Mount[]>();

  protected readonly entries = computed(() => {
    const events = this.events();
    // When agents talk, their messages say what the evidence events would.
    const spoken = events.some((event) => event.kind === 'agent_message');
    return events
      .filter((event) => !spoken || !['evidence_added', 'challenged'].includes(event.kind))
      .map((event) => this.entry(event));
  });

  private entry(event: BenchEvent): Entry {
    const at = event.at === undefined ? '' : clockTime(event.at);
    const byStation = (element: ElementId) =>
      this.mounts().find((mount) => mount.station === element)?.label ?? element;
    const byId = (id: string) => this.mounts().find((mount) => mount.id === id)?.label ?? id;
    switch (event.kind) {
      case 'finding_opened':
        return {
          who: 'Flagged',
          text: `From ${event.source.what} to ${event.sink.what}.`,
          at,
          shape: 'claim',
          color: COLOR.scanner,
        };
      case 'evidence_added':
        return {
          who: `${byStation(event.element)} adds evidence`,
          text: sentenceCase(event.note),
          at,
          shape: 'answer',
          color: COLOR[event.element],
        };
      case 'evidence_missing':
        return {
          who: `${byStation(event.element)} finds a gap`,
          text: sentenceCase(event.note),
          at,
          shape: 'gap',
          color: COLOR[event.element],
        };
      case 'challenged':
        return {
          who: `${byStation(event.element)} challenges`,
          text: sentenceCase(event.question),
          at,
          shape: 'challenge',
          color: COLOR[event.element],
        };
      case 'agent_message': {
        const shape = {
          proposes: 'claim',
          challenges: 'challenge',
          answers: 'answer',
          accepts: 'verdict',
          rejects: 'challenge',
        } as const;
        return {
          who: `${byId(event.from)} ${event.move}`,
          text: event.text,
          at,
          shape: shape[event.move],
          color: LIGHT_COLOR.ai,
        };
      }
      case 'status_changed':
        return {
          who: `${byStation(event.element)} sets ${STATUS[event.status].label.toLowerCase()}`,
          text: sentenceCase(event.reason),
          at,
          shape: 'verdict',
          color: COLOR[event.element],
        };
    }
  }
}

function sentenceCase(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}
