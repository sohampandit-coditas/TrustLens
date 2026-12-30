import { httpResource } from '@angular/common/http';
import { Component, computed, input } from '@angular/core';

import { readReport } from '../features/report/markdown';
import { spectrumOf } from '../scene/spectrum';
import { Spectrum } from './spectrum';

/** The spectrum of a stored report, read from the report itself. */
@Component({
  selector: 'app-report-strip',
  imports: [Spectrum],
  template: '<app-spectrum [lines]="lines()" />',
})
export class ReportStrip {
  readonly id = input.required<string>();

  private readonly markdown = httpResource.text(() => `/api/v1/investigations/${this.id()}/report`);
  protected readonly lines = computed(() =>
    this.markdown.hasValue() ? spectrumOf(readReport(this.markdown.value())) : [],
  );
}
