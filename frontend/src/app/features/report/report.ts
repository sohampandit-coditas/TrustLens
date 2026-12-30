import { NgTemplateOutlet } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { Component, DestroyRef, computed, inject, input, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

import { CheckOut } from '../../core/api/models/check-out';
import { BenchStore } from '../../scene/bench-store';
import { Talk } from '../talk/talk';
import { readReport } from './markdown';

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
  imports: [NgTemplateOutlet, RouterLink, Talk],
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

  constructor() {
    const bench = inject(BenchStore);
    bench.quiet.set(true);
    inject(DestroyRef).onDestroy(() => bench.quiet.set(false));
  }
}
