import { Component } from '@angular/core';

import { Bench } from '../../bench/bench';
import { SAMPLE_EVENTS } from '../../bench/sample-events';
import { FindingStatus, STATUS, Severity } from '../../ui/finding-status';
import { SeverityTag } from '../../ui/severity-tag';
import { StatusMarker } from '../../ui/status-marker';

@Component({
  selector: 'app-gallery',
  imports: [Bench, SeverityTag, StatusMarker],
  templateUrl: './gallery.html',
})
export class Gallery {
  protected readonly events = SAMPLE_EVENTS;
  protected readonly states = Object.entries(STATUS).map(([id, state]) => ({
    id: id as FindingStatus,
    ...state,
  }));
  protected readonly severities: Severity[] = ['critical', 'high', 'medium', 'low'];
  protected readonly surfaces = [
    { name: 'Bench', use: 'Page', tone: 'bg-bench' },
    { name: 'Plate', use: 'Panel', tone: 'bg-plate' },
    { name: 'Raised', use: 'Menu, selected row', tone: 'bg-raised' },
  ];
  protected readonly lights = [
    { name: 'Teal', use: 'Deterministic scanner evidence', tone: 'bg-beam-scanner' },
    { name: 'Blue', use: 'Traced data flow', tone: 'bg-beam-trace' },
    { name: 'Violet', use: 'AI interpretation', tone: 'bg-beam-ai' },
    { name: 'White', use: 'Reproduced: the colours recombine', tone: 'bg-beam-white' },
  ];
}
