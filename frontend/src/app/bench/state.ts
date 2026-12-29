import { STATUS, FindingStatus, Severity } from '../ui/finding-status';
import { BenchEvent, CodePlace, ElementId, InvestigationEvent, Stage } from './events';

export const ELEMENTS: { id: ElementId; label: string }[] = [
  { id: 'scanner', label: 'Scanner' },
  { id: 'trace', label: 'Data flow' },
  { id: 'ai', label: 'AI review' },
  { id: 'verify', label: 'Verification' },
];

export const STAGES: Record<Stage, string> = {
  queued: 'Queued',
  scanning: 'Scanning',
  investigating: 'Investigating',
  verifying: 'Verifying',
  reporting: 'Writing the report',
  purging: 'Removing the code',
  complete: 'Complete',
  complete_with_gaps: 'Complete with gaps',
  paused: 'Paused',
  failed: 'Failed',
  cancelled: 'Cancelled',
};

/** The stage the investigation was in after these events, if any of them say. */
export function stageAt(events: readonly InvestigationEvent[]): Stage | null {
  let stage: Stage | null = null;
  for (const event of events) {
    if (event.kind === 'stage_changed') {
      stage = event.stage;
    }
  }
  return stage;
}

export interface Finding {
  id: string;
  /** Position on the bench, counted from 1. */
  lane: number;
  title: string;
  severity: Severity;
  source: CodePlace;
  sink: CodePlace;
  status: FindingStatus;
  evidence: ReadonlySet<ElementId>;
  missing: ElementId | null;
  refutedAt: ElementId | null;
}

/** The bench after the given events, in the order they happened. */
export function findingsFrom(events: readonly InvestigationEvent[]): Finding[] {
  const findings = new Map<string, Finding>();
  for (const event of events) {
    if (!('finding' in event)) {
      continue;
    }
    if (event.kind === 'finding_opened') {
      findings.set(event.finding, {
        id: event.finding,
        lane: findings.size + 1,
        title: event.title,
        severity: event.severity,
        source: event.source,
        sink: event.sink,
        status: 'detected',
        evidence: new Set(),
        missing: null,
        refutedAt: null,
      });
      continue;
    }
    const finding = findings.get(event.finding);
    if (finding) {
      findings.set(finding.id, apply(finding, event));
    }
  }
  return [...findings.values()];
}

function apply(finding: Finding, event: BenchEvent): Finding {
  switch (event.kind) {
    case 'evidence_added':
      return {
        ...finding,
        evidence: new Set([...finding.evidence, event.element]),
        missing: finding.missing === event.element ? null : finding.missing,
      };
    case 'evidence_missing':
      return { ...finding, missing: event.element };
    case 'status_changed':
      return {
        ...finding,
        status: event.status,
        refutedAt: event.status === 'false_positive' ? event.element : null,
      };
    default:
      return finding;
  }
}

function elementName(id: ElementId): string {
  return ELEMENTS.find((element) => element.id === id)!.label;
}

/** One plain sentence per event, for the text view and screen readers. */
export function describe(
  event: InvestigationEvent,
  name: (agent: string) => string = (agent) => agent,
): string {
  switch (event.kind) {
    case 'agent_joined':
      return `${event.label} joined the investigation.`;
    case 'agent_state':
      return `${name(event.agent)}: ${event.state}.`;
    case 'stage_changed':
      return `The investigation is now: ${STAGES[event.stage].toLowerCase()}.`;
    case 'scan_ran':
      return `${event.tool} scanned the code.`;
    case 'agent_message':
      return `${name(event.from)} ${event.move}, to ${name(event.to)}: ${event.text}`;
    case 'finding_opened':
      return `${event.title}: opened, from ${event.source.what} to ${event.sink.what}.`;
    case 'evidence_added':
      return `${elementName(event.element)} added evidence: ${event.note}`;
    case 'evidence_missing':
      return `${elementName(event.element)} has no evidence yet: ${event.note}`;
    case 'challenged':
      return `${elementName(event.element)} challenged the claim: ${event.question}`;
    case 'status_changed':
      return `${elementName(event.element)} set the status to ${STATUS[event.status].label}: ${event.reason}`;
  }
}
