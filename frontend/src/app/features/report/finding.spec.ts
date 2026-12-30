import { findingBlocks } from './finding';
import { readReport } from './markdown';

const REPORT = [
  '# TrustLens report: o/r',
  '## 2 problems to fix',
  '### User input runs as code',
  'Severity: Critical. `app/a.js`, line 9',
  '**What is wrong.** It runs.',
  '```',
  ' 8      const a = 1;',
  ' 9        eval(x);',
  '10',
  '```',
  '`app/b.js`, line 2',
  '```',
  '2  eval(y);',
  '```',
].join('\n');

it('marks the faulty line in every place a finding names', () => {
  const [entry] = readReport(REPORT).sections[0].entries;
  const code = findingBlocks(entry).flatMap((block) => (block.kind === 'lines' ? block.lines : []));

  expect(code).toEqual([
    { number: '8', text: 'const a = 1;', hit: false },
    { number: '9', text: '  eval(x);', hit: true },
    { number: '10', text: '', hit: false },
    { number: '2', text: 'eval(y);', hit: true },
  ]);
});
