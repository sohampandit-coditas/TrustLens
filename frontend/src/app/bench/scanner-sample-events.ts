import { InvestigationEvent } from './events';
import { SAMPLE_EVENTS } from './sample-events';

/** SAMPLE DATA for the gallery: the scanners-only pipeline, with its stages. */
const firstVerdict = SAMPLE_EVENTS.findIndex((event) => event.kind === 'challenged');

export const SCANNER_SAMPLE_EVENTS: readonly InvestigationEvent[] = [
  { kind: 'stage_changed', stage: 'scanning' },
  ...SAMPLE_EVENTS.slice(0, firstVerdict),
  { kind: 'stage_changed', stage: 'verifying' },
  ...SAMPLE_EVENTS.slice(firstVerdict),
  { kind: 'stage_changed', stage: 'complete' },
];
