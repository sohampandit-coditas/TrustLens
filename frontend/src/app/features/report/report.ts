import { DecimalPipe, NgTemplateOutlet } from '@angular/common';
import { httpResource } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  ElementRef,
  afterRenderEffect,
  computed,
  inject,
  input,
  linkedSignal,
  signal,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';

import { CheckOut } from '../../core/api/models/check-out';
import { BenchStore } from '../../scene/bench-store';
import { BANDS, Level, Line, hue, isLit, spectrumOf } from '../../scene/spectrum';
import { Spectrum } from '../../ui/spectrum';
import { Talk } from '../talk/talk';
import { findingBlocks } from './finding';
import { readReport } from './markdown';

const LABELS: Record<Level, [one: string, many: string]> = {
  look: ['worth a look', 'worth a look'],
  low: ['low', 'low'],
  faster: ['way to make it faster', 'ways to make it faster'],
  medium: ['medium', 'medium'],
  high: ['high', 'high'],
  critical: ['critical', 'critical'],
};
/** The list and the open finding stand side by side from this width. */
const SIDE_BY_SIDE = '(min-width: 1100px)';

const LANGUAGES: Record<string, string> = {
  python: 'Python',
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  tsx: 'TypeScript (TSX)',
  c_sharp: 'C#',
  csharp: 'C#',
  java: 'Java',
  go: 'Go',
  ruby: 'Ruby',
  php: 'PHP',
  rust: 'Rust',
  kotlin: 'Kotlin',
  swift: 'Swift',
  c: 'C',
  cpp: 'C++',
  html: 'HTML',
  css: 'CSS',
};

/** The stored report as a page: the same words as the downloaded file. */
@Component({
  selector: 'app-report',
  imports: [DecimalPipe, NgTemplateOutlet, RouterLink, Spectrum, Talk],
  templateUrl: './report.html',
})
export class Report {
  readonly id = input.required<string>();

  protected readonly markdown = httpResource.text(
    () => `/api/v1/investigations/${this.id()}/report`,
  );
  protected readonly talking = signal(false);
  private readonly check = httpResource<CheckOut>(() => `/api/v1/checks/${this.id()}`);
  /** What the code is written in, the most used first. */
  protected readonly stack = computed(() => {
    const stack = this.check.hasValue() ? this.check.value().stack : null;
    if (!stack) {
      return null;
    }
    const counted = Object.entries(stack.languages).sort(([, a], [, b]) => b - a);
    const most = counted[0]?.[1] ?? 1;
    const languages = counted.map(([key, files]) => ({
      name: LANGUAGES[key] ?? key,
      files,
      share: (files / most) * 100,
    }));
    return { ...stack, languages };
  });

  protected readonly page = computed(() =>
    this.markdown.hasValue() ? readReport(this.markdown.value()) : null,
  );

  protected readonly repository = computed(() =>
    this.page()?.title.replace(/^TrustLens report: /, ''),
  );

  protected readonly lines = computed(() => {
    const page = this.page();
    return page ? spectrumOf(page) : [];
  });
  protected readonly bands = computed(() => {
    const lines = this.lines();
    // Findings of the same kind that are only worth a look share one line, so the report's own
    // number is shown.
    const unsure = this.page()?.sections.find((section) => / worth a look$/.test(section.title));
    return BANDS.map(({ level, start, end, from, to }) => {
      const count = level === 'look' && unsure ? parseInt(unsure.title, 10) : 0;
      const number = count || lines.filter((line) => line.level === level).length;
      return {
        level,
        number,
        label: LABELS[level][number === 1 ? 0 : 1],
        left: start * 100,
        width: (end - start) * 100,
        colour: hue((from + to) / 2, 1, 0.12),
      };
    });
  });
  /** The most serious kind that was found is open first. */
  protected readonly level = linkedSignal<Level | null>(
    () => [...this.bands()].reverse().find((band) => band.number)?.level ?? null,
  );
  protected readonly band = computed(() => this.bands().find((b) => b.level === this.level()));
  protected readonly listed = computed(() =>
    this.lines().filter((line) => line.level === this.level()),
  );
  protected readonly picked = linkedSignal<Line | null>(() => this.listed()[0] ?? null);
  protected readonly finding = computed(() => {
    const picked = this.picked();
    return (
      picked && {
        ...picked.entry,
        blocks: findingBlocks(picked.entry),
        colour: hue(picked.nm, 1, 0.12),
        tint: hue(picked.nm, 0.3),
      }
    );
  });
  /** What the report says where it found nothing, or could not be sure. */
  protected readonly notes = computed(() => {
    const unsure = this.level() === 'look';
    return (this.page()?.sections ?? [])
      .filter((section) => isLit(section))
      .filter((section) => !section.entries.length || (unsure && / look$/.test(section.title)))
      .flatMap((section) => section.blocks);
  });
  protected readonly rest = computed(
    () => this.page()?.sections.filter((section) => !isLit(section)) ?? [],
  );

  protected readonly sideBySide = signal(false);
  protected readonly beam = signal<{ path: string; mirrors: string; end: number } | null>(null);
  private readonly light = viewChild<ElementRef<HTMLElement>>('light');
  private readonly resized = signal(0);

  constructor() {
    const bench = inject(BenchStore);
    const destroy = inject(DestroyRef);
    bench.quiet.set(true);
    destroy.onDestroy(() => bench.reset());

    const media = window.matchMedia(SIDE_BY_SIDE);
    const measure = () => this.sideBySide.set(media.matches);
    measure();
    media.addEventListener('change', measure);
    destroy.onDestroy(() => media.removeEventListener('change', measure));

    const watcher = new ResizeObserver(() => this.resized.update((times) => times + 1));
    destroy.onDestroy(() => watcher.disconnect());
    afterRenderEffect((onCleanup) => {
      const light = this.light()?.nativeElement;
      if (light) {
        watcher.observe(light);
        onCleanup(() => watcher.unobserve(light));
      }
    });
    afterRenderEffect(() => {
      this.resized();
      this.finding();
      this.beam.set(this.sideBySide() ? this.route() : null);
    });
  }

  protected choose(line: Line): void {
    this.level.set(line.level);
    this.picked.set(line);
  }

  /** From the picked line in the spectrum, by two small mirrors, to the faulty line of code. */
  private route(): { path: string; mirrors: string; end: number } | null {
    const light = this.light()?.nativeElement;
    const picked = this.picked();
    const strip = light?.querySelector('canvas');
    const hit = light?.querySelector('.code-lane .code-hit');
    if (!light || !picked || !strip || !hit) {
      return null;
    }
    const origin = light.getBoundingClientRect();
    const spectrum = strip.getBoundingClientRect();
    const lane = hit.getBoundingClientRect();
    const x = Math.round(spectrum.left - origin.left + picked.x * spectrum.width);
    const top = Math.round(spectrum.bottom - origin.top - 32);
    const bottom = Math.round(lane.top - origin.top + lane.height / 2);
    const left = lane.left - origin.left;
    if (x > left + 8 && x < left + lane.width - 8) {
      return { path: `M${x} ${top}V${bottom}`, mirrors: '', end: x - left };
    }
    const to = Math.round(left + lane.width / 2);
    const rail = top + 40;
    const mirror = (at: number) => `M${at - 7} ${rail - 7}l14 14`;
    return {
      path: `M${x} ${top}V${rail}H${to}V${bottom}`,
      mirrors: mirror(x) + mirror(to),
      end: to - left,
    };
  }
}
