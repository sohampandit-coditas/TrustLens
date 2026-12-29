import { FindingStatus, Severity } from '../ui/finding-status';

/** The lenses a claim passes through, in order along the bench. */
export type ElementId = 'scanner' | 'trace' | 'ai' | 'verify';

export interface CodePlace {
  what: string;
  file: string;
  line: number;
}

/** Everything the bench can show. It draws nothing that no event says happened. */
export type BenchEvent =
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
    };
