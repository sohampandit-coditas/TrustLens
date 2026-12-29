/** What the bench shows. It is made from stored events only, never from a clock. */
export interface BenchView {
  mode: 'home' | 'live';
  /** How many stages a stored event says have finished. */
  done: number;
  outcome: 'running' | 'ready' | 'stopped' | 'failed';
  /** False for still light, reduced motion or a lost connection. */
  moving: boolean;
  /** The sign-in page: light runs the whole bench once, then keeps drifting. No stage names. */
  entrance?: boolean;
}

export const STAGE_NAMES = ['Getting the code', 'Scanning', 'Writing the report'] as const;

export const HOME_VIEW: BenchView = { mode: 'home', done: 0, outcome: 'running', moving: false };
