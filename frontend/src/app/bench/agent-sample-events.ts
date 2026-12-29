import { ElementId, InvestigationEvent } from './events';
import { SAMPLE_EVENTS } from './sample-events';

/**
 * SAMPLE DATA for the gallery: the same findings investigated by agents.
 * No agent ran and nothing here was found in any codebase.
 */
const CREW: [string, string, 'front' | 'back', ElementId?][] = [
  ['opengrep', 'Opengrep', 'front', 'scanner'],
  ['injection', 'Injection', 'front', 'trace'],
  ['exploitability', 'Exploitability', 'front', 'ai'],
  ['verification', 'Verification', 'front', 'verify'],
  ['orchestrator', 'Orchestrator', 'back'],
  ['secrets', 'Secrets and Data', 'back'],
  ['dependency', 'Dependency', 'back'],
  ['architecture', 'Architecture', 'back'],
  ['optimisation', 'Optimisation', 'back'],
];

const joined: InvestigationEvent[] = CREW.map(([agent, label, row, station]) => ({
  kind: 'agent_joined',
  agent,
  label,
  row,
  station,
  at: 0,
}));

const before: InvestigationEvent[] = [
  { kind: 'stage_changed', stage: 'scanning', at: 2 },
  { kind: 'scan_ran', tool: 'Opengrep', at: 4, until: 41 },
  { kind: 'scan_ran', tool: 'Secrets scan', at: 12, until: 58 },
  { kind: 'scan_ran', tool: 'Dependency scan', at: 20, until: 83 },
  { kind: 'agent_state', agent: 'opengrep', state: 'Finished scanning', at: 85 },
  { kind: 'stage_changed', stage: 'investigating', at: 88 },
  { kind: 'agent_state', agent: 'orchestrator', state: 'Sharing out findings', at: 90 },
];

/** Messages placed after the event they answer. */
const AFTER: Record<string, InvestigationEvent[]> = {
  'evidence_added sql trace': [
    {
      kind: 'agent_message',
      finding: 'sql',
      from: 'injection',
      to: 'verification',
      move: 'proposes',
      text: 'The query parameter reaches the query as text. Nothing binds it.',
    },
    { kind: 'agent_state', agent: 'injection', state: 'Proposed a finding', about: 'sql' },
  ],
  'challenged path verify': [
    { kind: 'stage_changed', stage: 'verifying' },
    {
      kind: 'agent_message',
      finding: 'path',
      from: 'verification',
      to: 'injection',
      move: 'challenges',
      text: 'Does anything strip directory parts from the name first?',
    },
    { kind: 'agent_state', agent: 'verification', state: 'Challenging a claim', about: 'path' },
  ],
  'evidence_added path ai': [
    {
      kind: 'agent_message',
      finding: 'path',
      from: 'injection',
      to: 'verification',
      move: 'answers',
      text: 'No. The name is joined to the folder as it arrived.',
    },
    { kind: 'agent_state', agent: 'injection', state: 'Answered the challenge', about: 'path' },
  ],
  'status_changed path verify': [
    {
      kind: 'agent_message',
      finding: 'path',
      from: 'verification',
      to: 'injection',
      move: 'accepts',
      text: 'The path holds from the upload to the write.',
    },
    { kind: 'agent_state', agent: 'verification', state: 'Accepted a finding', about: 'path' },
  ],
  'status_changed html ai': [
    {
      kind: 'agent_message',
      finding: 'html',
      from: 'exploitability',
      to: 'injection',
      move: 'rejects',
      text: 'The value is escaped before it is stored, so the page shows it as text.',
    },
    { kind: 'agent_state', agent: 'exploitability', state: 'Refuted a claim', about: 'html' },
  ],
  'status_changed sql verify': [
    { kind: 'agent_state', agent: 'verification', state: 'Accepted a finding', about: 'sql' },
    { kind: 'stage_changed', stage: 'reporting' },
    { kind: 'agent_state', agent: 'orchestrator', state: 'Finished' },
    { kind: 'stage_changed', stage: 'complete' },
  ],
};

let clock = 95;
const investigated = SAMPLE_EVENTS.flatMap((event): InvestigationEvent[] => {
  const key = `${event.kind} ${event.finding} ${'element' in event ? event.element : ''}`;
  return [event, ...(AFTER[key] ?? [])].map((item) => ({ ...item, at: (clock += 8) }));
});

export const AGENT_SAMPLE_EVENTS: readonly InvestigationEvent[] = [
  ...joined,
  ...before,
  ...investigated,
];
