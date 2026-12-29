import { FindingStatus, Severity } from '../ui/finding-status';

/** The lenses a claim passes through, in order along the bench. */
export type ElementId = 'scanner' | 'trace' | 'ai' | 'verify';

export interface CodePlace {
  what: string;
  file: string;
  line: number;
  /** The line of source itself, when the event carries it. */
  code?: string;
}

/** Seconds from the start of the investigation. */
export interface Timed {
  at?: number;
}

export type Move = 'proposes' | 'challenges' | 'answers' | 'accepts' | 'rejects';

/** Everything the bench can show. It draws nothing that no event says happened. */
export type BenchEvent = Timed &
  (
    | {
        kind: 'finding_opened';
        finding: string;
        title: string;
        severity: Severity;
        source: CodePlace;
        sink: CodePlace;
      }
    | { kind: 'evidence_added'; finding: string; element: ElementId; note: string }
    | { kind: 'evidence_missing'; finding: string; element: ElementId; note: string }
    | { kind: 'challenged'; finding: string; element: ElementId; question: string }
    | {
        kind: 'status_changed';
        finding: string;
        status: FindingStatus;
        element: ElementId;
        reason: string;
      }
    | {
        kind: 'agent_message';
        finding: string;
        from: string;
        to: string;
        move: Move;
        text: string;
      }
  );

/** Where the investigation itself has got to. */
export type Stage =
  | 'queued'
  | 'scanning'
  | 'investigating'
  | 'verifying'
  | 'reporting'
  | 'purging'
  | 'complete'
  | 'complete_with_gaps'
  | 'paused'
  | 'failed'
  | 'cancelled';

/** What the investigation, its agents and tools did, apart from any one finding. */
export type CrewEvent = Timed &
  (
    | {
        kind: 'agent_joined';
        agent: string;
        label: string;
        row: 'front' | 'back';
        /** The place on the beam this agent stands at, for the front row. */
        station?: ElementId;
      }
    // `about` names the finding it was done for. Without one it is about no finding.
    | { kind: 'agent_state'; agent: string; state: string; about?: string }
    | { kind: 'scan_ran'; tool: string; until: number }
    | { kind: 'stage_changed'; stage: Stage }
  );

export type InvestigationEvent = BenchEvent | CrewEvent;
