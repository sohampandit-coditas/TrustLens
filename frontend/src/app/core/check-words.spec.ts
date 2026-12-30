import { CheckOut } from './api/models/check-out';
import { checkWords } from './check-words';

const check = (status: string, stages: string[] = [], more: Partial<CheckOut> = {}): CheckOut => ({
  id: 'c',
  repository: 'o/r',
  status,
  stages,
  gaps: [],
  reason: null,
  counts: null,
  double_checked: false,
  progress: null,
  stack: null,
  last_seq: 0,
  created_at: '',
  updated_at: '',
  ...more,
});

describe('checkWords', () => {
  it('moves on only when a stored stage says so', () => {
    expect(checkWords(check('scanning'), false)).toMatchObject({
      title: 'Getting the code',
      done: 0,
    });
    expect(checkWords(check('scanning', ['code']), false)).toMatchObject({
      title: 'Scanning',
      done: 1,
    });
  });

  it('counts what has been double-checked', () => {
    const progress = { checked: 3, total: 8 };

    expect(checkWords(check('investigating', [], { progress }), false).line).toBe(
      '3 of 8 possible problems checked',
    );
  });

  it('says the connection is lost only while work goes on', () => {
    expect(checkWords(check('reporting'), true).line).toContain('Connection lost');
    expect(checkWords(check('complete'), true).line).not.toContain('Connection lost');
  });

  it('never calls a check with gaps clean', () => {
    const words = checkWords(
      check('complete_with_gaps', [], { gaps: ['Packages: osv.dev did not answer.', 'Other'] }),
      false,
    );

    expect(words.title).toBe('Ready, with gaps');
    expect(words.line).toContain('osv.dev did not answer');
    expect(words.line).toContain('1 more');
  });

  it('gives the reason for a failure', () => {
    expect(checkWords(check('failed', [], { reason: 'Too large.' }), false)).toMatchObject({
      title: 'Could not finish',
      line: 'Too large.',
      outcome: 'failed',
    });
  });
});
