/** What the bench shows. It is made from stored events only, never from a clock. */
export interface BenchView {
  mode: 'home' | 'live';
  /** How many stages a stored event says have finished. */
  done: number;
  outcome: 'running' | 'ready' | 'stopped' | 'failed';
  /** False for still light, reduced motion or a lost connection. */
  moving: boolean;
  /** True when agents double-check, which puts a fourth lens on the rail. */
  checking?: boolean;
  /** The sign-in page: light runs the whole bench once, then keeps drifting. No stage names. */
  entrance?: boolean;
}

export const stageNames = (checking?: boolean): string[] =>
  checking
    ? ['Getting the code', 'Scanning', 'Double-checking', 'Writing the report']
    : ['Getting the code', 'Scanning', 'Writing the report'];

export const HOME_VIEW: BenchView = { mode: 'home', done: 0, outcome: 'running', moving: false };
