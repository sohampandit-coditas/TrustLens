import { NgTemplateOutlet } from '@angular/common';
import { httpResource } from '@angular/common/http';
import { Component, DestroyRef, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { BenchStore } from '../../scene/bench-store';
import { readReport } from './markdown';

/** The stored report as a page: the same words as the downloaded file. */
@Component({
  selector: 'app-report',
  imports: [NgTemplateOutlet, RouterLink],
  templateUrl: './report.html',
})
export class Report {
  readonly id = input.required<string>();

  protected readonly markdown = httpResource.text(
    () => `/api/v1/investigations/${this.id()}/report`,
  );
  protected readonly page = computed(() =>
    this.markdown.hasValue() ? readReport(this.markdown.value()) : null,
  );

  constructor() {
    const bench = inject(BenchStore);
    bench.quiet.set(true);
    inject(DestroyRef).onDestroy(() => bench.quiet.set(false));
  }
}
