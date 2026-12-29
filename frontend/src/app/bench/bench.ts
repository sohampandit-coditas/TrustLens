import {
  Component,
  DestroyRef,
  computed,
  effect,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';

import { Motion } from '../core/motion';
import { FindingMenu } from '../layout/finding-menu';
import { SEVERITY, STATUS } from '../ui/finding-status';
import { LightFibre } from '../ui/light-fibre';
import { mediaQuery } from '../ui/media';
import { SeverityTag } from '../ui/severity-tag';
import { StatusMarker } from '../ui/status-marker';
import { StillLight } from '../ui/still-light';
import { Bench2d } from './bench-2d';
import { Bench3d } from './bench-3d';
import { InvestigationEvent } from './events';
import { Exchange } from './exchange';
import { challengedAt, lastExchange, mountsFrom } from './mounts';
import type { FrameReport, SceneModel } from './scene';
import { STAGES, describe, findingsFrom, stageAt } from './state';
import { Timeline } from './timeline';

type BenchView = '3d' | '2d' | 'text';

const STEP_MS = 1200;
const TICKS = 36;

/** The theatre: the bench, the finding on it, where it happens and how it got there. */
@Component({
  selector: 'app-bench',
  imports: [
    Bench2d,
    Bench3d,
    Exchange,
    LightFibre,
    SeverityTag,
    StatusMarker,
    StillLight,
    Timeline,
  ],
  templateUrl: './bench.html',
  host: { class: 'block' },
})
export class Bench {
  readonly events = input.required<readonly InvestigationEvent[]>();
  readonly heading = input('Investigation');
  /** Shown permanently when the events are not from a real investigation. */
  readonly label = input<string | null>(null);

  private readonly threeD = viewChild(Bench3d);
  private readonly menu = inject(FindingMenu);
  private readonly still = inject(Motion);

  /** Below this the 2D bench sits above the messages. */
  protected readonly wide = mediaQuery('(min-width: 1024px)');
  protected readonly sideBySide = mediaQuery('(min-width: 1440px)');
  protected readonly noWebgl = signal(false);
  private readonly chosenView = signal<BenchView | null>(null);
  protected readonly view = computed<BenchView>(() => {
    const view = this.chosenView() ?? (this.still.reducedMotion() ? '2d' : '3d');
    return view === '3d' && (!this.wide() || this.noWebgl()) ? '2d' : view;
  });
  protected readonly views = computed(() =>
    [
      { id: '3d' as const, label: '3D', shown: this.wide() && !this.noWebgl() },
      { id: '2d' as const, label: '2D', shown: true },
      { id: 'text' as const, label: 'Text', shown: true },
    ].filter((view) => view.shown),
  );

  protected readonly meanings = STATUS;
  protected readonly severities = SEVERITY;
  protected readonly sentence = describe;
  protected readonly name = (id: string) =>
    this.mounts().find((mount) => mount.id === id)?.label ?? id;

  /** How many events have happened; null means all of them. */
  private readonly position = linkedSignal<readonly InvestigationEvent[], number | null>({
    source: this.events,
    computation: () => null,
  });
  /** Agents are on the rail before anything happens to a finding. */
  protected readonly roster = computed(() => {
    const first = this.events().findIndex((event) => event.kind !== 'agent_joined');
    return Math.max(0, first);
  });
  protected readonly count = computed(() => this.position() ?? this.events().length);
  protected readonly past = computed(() => this.events().slice(0, this.count()));
  protected readonly findings = computed(() => findingsFrom(this.past()));
  protected readonly latest = computed(() => this.past().at(-1));
  protected readonly stage = computed(() => {
    const stage = stageAt(this.past());
    return stage && STAGES[stage];
  });
  protected readonly ticks = computed(() => {
    const done = Math.round((this.count() / this.events().length) * TICKS);
    return Array.from({ length: TICKS }, (_, index) => index < done);
  });

  private readonly chosen = signal<string | null>(null);
  protected readonly selected = computed(
    () =>
      this.findings().find((finding) => finding.id === this.chosen()) ?? this.findings()[0] ?? null,
  );
  protected readonly history = computed(() =>
    this.past().flatMap((event) =>
      'finding' in event && event.finding === this.selected()?.id ? [event] : [],
    ),
  );
  protected readonly mounts = computed(() => mountsFrom(this.past(), this.selected()));
  protected readonly model = computed<SceneModel>(() => ({
    mounts: this.mounts(),
    finding: this.selected(),
    challengedAt: challengedAt(this.past(), this.selected()?.id),
    exchange: lastExchange(this.past(), this.selected()?.id),
    running: this.playing(),
  }));
  protected readonly places = computed(() => {
    const finding = this.selected();
    return finding
      ? [
          { role: 'Source', place: finding.source, sink: false },
          { role: 'Sink', place: finding.sink, sink: true },
        ]
      : [];
  });

  private timer: ReturnType<typeof setInterval> | null = null;
  protected readonly playing = signal(false);

  protected readonly measuring = signal(false);
  protected readonly frames = signal<FrameReport | null>(null);

  constructor() {
    effect(() =>
      this.menu.list.set({
        title: this.heading(),
        note: `${this.findings().length} findings`,
        findings: this.findings(),
        selected: this.selected()?.id ?? null,
        select: (id) => this.pick(id),
      }),
    );
    inject(DestroyRef).onDestroy(() => {
      this.pause();
      this.menu.list.set(null);
    });
  }

  protected pick(id: string): void {
    this.chosen.set(id);
  }

  protected show(view: BenchView): void {
    this.chosenView.set(view);
  }

  protected seek(count: number): void {
    this.pause();
    this.position.set(Math.max(this.roster(), Math.min(count, this.events().length)));
  }

  protected play(): void {
    if (this.playing()) {
      this.pause();
      return;
    }
    if (this.count() === this.events().length) {
      this.position.set(this.roster());
    }
    this.playing.set(true);
    this.timer = setInterval(() => {
      this.position.set(this.count() + 1);
      if (this.count() >= this.events().length) {
        this.pause();
      }
    }, STEP_MS);
  }

  protected async measure(): Promise<void> {
    const running = this.threeD()?.measure();
    if (!running) {
      return;
    }
    this.measuring.set(true);
    this.frames.set(await running);
    this.measuring.set(false);
  }

  private pause(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.playing.set(false);
  }
}
