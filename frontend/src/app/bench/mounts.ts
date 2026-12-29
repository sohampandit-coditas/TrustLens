import { STATUS } from '../ui/finding-status';
import { ElementId, InvestigationEvent } from './events';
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
      agents.set(id, { id, label, row, station, state: '' });
    } else if (event.kind === 'agent_state') {
      const agent = agents.get(event.agent);
      if (agent) {
        agents.set(agent.id, { ...agent, state: event.state });
      }
    }
  }
  if (agents.size) {
    return [...agents.values()];
  }
  return ELEMENTS.map(({ id, label }) => ({
    id,
    label,
    row: 'front',
    station: id,
    state: stageState(events, finding?.id, id),
  }));
}

function stageState(
  events: readonly InvestigationEvent[],
  finding: string | undefined,
  element: ElementId,
): string {
  for (let index = events.length - 1; index >= 0; index--) {
    const event = events[index];
    if (!('finding' in event) || event.finding !== finding || !('element' in event)) {
      continue;
    }
    if (event.element !== element) {
      continue;
    }
    switch (event.kind) {
      case 'evidence_added':
        return 'Added evidence';
      case 'evidence_missing':
        return 'No evidence';
      case 'challenged':
        return 'Challenged it';
      case 'status_changed':
        return `Set ${STATUS[event.status].label.toLowerCase()}`;
    }
  }
  return 'Nothing yet';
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
