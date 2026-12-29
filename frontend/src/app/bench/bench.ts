import { Component, DestroyRef, computed, inject, input, signal, viewChild } from '@angular/core';

import { SeverityTag } from '../ui/severity-tag';
import { StatusMarker } from '../ui/status-marker';
import { SEVERITY, STATUS } from '../ui/finding-status';
import { Bench2d } from './bench-2d';
import { Bench3d } from './bench-3d';
import { BenchEvent } from './events';
import type { FrameReport } from './scene';
import { describe, findingsFrom } from './state';

type BenchView = '3d' | '2d' | 'text';

const STEP_MS = 1200;

function prefersReducedMotion(): boolean {
  return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/** 3D suits a wide screen and someone who has not asked for less motion. */
function firstView(): BenchView {
  const narrow = window.matchMedia?.('(max-width: 639px)').matches ?? false;
  return narrow || prefersReducedMotion() ? '2d' : '3d';
}

@Component({
  selector: 'app-bench',
  imports: [Bench2d, Bench3d, SeverityTag, StatusMarker],
  templateUrl: './bench.html',
  host: { class: 'block' },
})
export class Bench {
  readonly events = input.required<readonly BenchEvent[]>();
  /** Shown permanently when the events are not from a real investigation. */
  readonly label = input<string | null>(null);

  private readonly threeD = viewChild(Bench3d);

  protected readonly views: { id: BenchView; label: string }[] = [
    { id: '3d', label: '3D' },
    { id: '2d', label: '2D' },
    { id: 'text', label: 'Text' },
  ];
  protected readonly view = signal(firstView());
  protected readonly animate = !prefersReducedMotion();
  protected readonly meanings = STATUS;
  protected readonly severities = SEVERITY;
  protected readonly sentence = describe;

  /** How many events have happened; null means all of them. */
  private readonly position = signal<number | null>(null);
  protected readonly count = computed(() => this.position() ?? this.events().length);
  protected readonly past = computed(() => this.events().slice(0, this.count()));
  protected readonly findings = computed(() => findingsFrom(this.past()));
  protected readonly latest = computed(() => this.past().at(-1));

  private readonly chosen = signal<string | null>(null);
  protected readonly selected = computed(() =>
    this.findings().find((finding) => finding.id === this.chosen()),
  );
  protected readonly history = computed(() =>
    this.past().filter((event) => event.finding === this.selected()?.id),
  );

  private timer: ReturnType<typeof setInterval> | null = null;
  protected readonly playing = signal(false);

  protected readonly measuring = signal(false);
  protected readonly frames = signal<FrameReport | null>(null);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.pause());
  }

  protected pick(id: string): void {
    this.chosen.update((current) => (current === id ? null : id));
  }

  protected seek(count: number): void {
    this.pause();
    this.position.set(Math.max(0, Math.min(count, this.events().length)));
  }

  protected play(): void {
    if (this.playing()) {
      this.pause();
      return;
    }
    if (this.count() === this.events().length) {
      this.position.set(0);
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
