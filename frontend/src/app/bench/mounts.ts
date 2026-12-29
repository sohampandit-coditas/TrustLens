import { STATUS } from '../ui/finding-status';
import { BenchEvent, ElementId, InvestigationEvent } from './events';
import { ELEMENTS, Finding } from './state';

/** A lens mount on a rail. Scanners-only mode has one per stage, agent mode one per agent. */
export interface Mount {
  id: string;
  label: string;
  /** What it last did, in words. Empty when no event says. */
  state: string;
  row: 'front' | 'back';
  /** Its place on the beam. Back-row mounts have none. */
  station?: ElementId;
  /** Lit while it is the one acting, faint once it has added to this finding, else dark. */
  light: 'now' | 'done' | 'idle';
}

/** The mounts the events so far describe, for the finding on the bench. */
export function mountsFrom(
  events: readonly InvestigationEvent[],
  finding: Finding | null,
): Mount[] {
  const agents = new Map<string, Mount>();
  for (const event of events) {
    if (event.kind === 'agent_joined') {
      const { agent: id, label, row, station } = event;
      agents.set(id, { id, label, row, station, state: '', light: 'idle' });
    }
  }
  const mounts: Mount[] = agents.size
    ? [...agents.values()]
    : ELEMENTS.map(({ id, label }) => ({
        id,
        label,
        row: 'front',
        station: id,
        state: '',
        light: 'idle',
      }));
  const notes = notesAbout(events, finding?.id, mounts);
  return lightMounts(
    mounts.map((mount) => ({ ...mount, state: notes.get(mount.id) ?? '' })),
    events,
    finding,
  );
}

/** What each mount last did for one finding. Work on other findings is not shown. */
function notesAbout(
  events: readonly InvestigationEvent[],
  finding: string | undefined,
  mounts: readonly Mount[],
): Map<string, string> {
  const notes = new Map<string, string>();
  for (const event of events) {
    if (event.kind === 'agent_state') {
      if (event.about && event.about === finding) {
        notes.set(event.agent, event.state);
      }
    } else if ('finding' in event && event.finding === finding && 'element' in event) {
      const actor = mounts.find((mount) => mount.station === event.element)?.id;
      const note = deed(event);
      if (actor && note) {
        notes.set(actor, note);
      }
    }
  }
  return notes;
}

function deed(event: BenchEvent): string {
  switch (event.kind) {
    case 'evidence_added':
      return 'Added evidence';
    case 'evidence_missing':
      return 'No evidence';
    case 'challenged':
      return 'Challenged it';
    case 'status_changed':
      return `Set ${STATUS[event.status].label.toLowerCase()}`;
    default:
      return '';
  }
}

/** Only what an event says has acted is lit, so each step shows who is doing what. */
function lightMounts(
  mounts: Mount[],
  events: readonly InvestigationEvent[],
  finding: Finding | null,
): Mount[] {
  const contributed = new Set<string>();
  for (const event of events) {
    if (subjectOf(event) === finding?.id) {
      const actor = actorOf(event, mounts);
      if (actor) {
        contributed.add(actor);
      }
    }
  }
  const latest = events.at(-1);
  // A step taken for another finding lights nothing on this one's bench.
  const elsewhere = latest && subjectOf(latest) && subjectOf(latest) !== finding?.id;
  const acting = latest && !elsewhere ? actorOf(latest, mounts) : undefined;
  return mounts.map((mount) => ({
    ...mount,
    light: mount.id === acting ? 'now' : contributed.has(mount.id) ? 'done' : 'idle',
  }));
}

/** The finding an event is about, if it is about one. */
function subjectOf(event: InvestigationEvent): string | undefined {
  if (event.kind === 'agent_state') {
    return event.about;
  }
  return 'finding' in event ? event.finding : undefined;
}

/** The mount an event is about, if it is about one. */
function actorOf(event: InvestigationEvent, mounts: readonly Mount[]): string | undefined {
  if (event.kind === 'agent_state') {
    return event.agent;
  }
  if (event.kind === 'agent_message') {
    return event.from;
  }
  if ('element' in event && event.element) {
    return mounts.find((mount) => mount.station === event.element)?.id;
  }
  return undefined;
}

/** The station that last challenged the finding, where a filter sits in the beam. */
export function challengedAt(
  events: readonly InvestigationEvent[],
  finding: string | undefined,
): ElementId | null {
  let at: ElementId | null = null;
  for (const event of events) {
    if (event.kind === 'challenged' && event.finding === finding) {
      at = event.element;
    }
  }
  return at;
}

/** The last message between agents about the finding: a thread of light between two mounts. */
export function lastExchange(
  events: readonly InvestigationEvent[],
  finding: string | undefined,
): { from: string; to: string } | null {
  let exchange: { from: string; to: string } | null = null;
  for (const event of events) {
    if (event.kind === 'agent_message' && event.finding === finding) {
      exchange = { from: event.from, to: event.to };
    }
  }
  return exchange;
}
