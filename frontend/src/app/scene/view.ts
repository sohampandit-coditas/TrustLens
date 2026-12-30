/** What the light shows. A check's stages come from stored events only, never from a clock. */
export interface BenchView {
  /** `ball`: light leaves a button and splits. `lenses`: the stages of a check. */
  mode: 'ball' | 'lenses';
  /** The ball seen from the other side, for a button on the right. */
  mirrored?: boolean;
  /** How many stages a stored event says have finished. */
  done: number;
  outcome: 'running' | 'ready' | 'stopped' | 'failed';
  /** True while the connection is lost: the light waits. */
  held?: boolean;
  /** True when agents double-check, which adds a fourth lens. */
  checking?: boolean;
}

export const stageNames = (checking?: boolean): string[] =>
  checking
    ? ['Getting the code', 'Scanning', 'Double-checking', 'Writing the report']
    : ['Getting the code', 'Scanning', 'Writing the report'];

export const BALL: BenchView = { mode: 'ball', done: 0, outcome: 'running' };
