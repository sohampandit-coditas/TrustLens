import { readReport, spans } from './markdown';

const REPORT = [
  '# TrustLens report: o/r',
  '',
  'Checked 1 March 2026.',
  '',
  '## 1 problem to fix',
  '',
  '### User input runs as code',
  '',
  'Severity: Critical. `app/a.js`, line 3',
  '',
  '**What is wrong.** A value \\<img src=x\\> is run.',
  '',
  '````',
  '3  eval(x) // ``` <script>alert(1)</script>',
  '## not a heading',
  '````',
  '',
  '## 1 way to make it faster',
  '',
  '### A query runs inside a loop',
  '',
  'Expected effect: Large. Not measured. `b.py`, line 9',
  '',
  '## What was not checked',
  '',
  '- Secrets: the scanner failed.',
  '- A second thing.',
].join('\n');

describe('readReport', () => {
  const page = readReport(REPORT);

  it('keeps the sections in the order of the file', () => {
    expect(page.title).toBe('TrustLens report: o/r');
    expect(page.sections.map((section) => section.title)).toEqual([
      '1 problem to fix',
      '1 way to make it faster',
      'What was not checked',
    ]);
  });

  it('gives problems a severity and faster ways an effect', () => {
    expect(page.sections[0].entries[0]).toMatchObject({ level: 'Critical', tone: 'tone-critical' });
    expect(page.sections[1].entries[0]).toMatchObject({ level: 'Large effect', tone: '' });
    expect(page.sections[0].entries[0].where).toContainEqual({ text: 'app/a.js', code: true });
  });

  it('keeps everything inside a code fence as it was', () => {
    const code = page.sections[0].entries[0].blocks.find((block) => block.kind === 'code');
    expect(code).toEqual({
      kind: 'code',
      text: '3  eval(x) // ``` <script>alert(1)</script>\n## not a heading',
    });
  });

  it('turns escaped characters back into plain text', () => {
    expect(spans('A \\<img\\> and \\*stars\\*')).toEqual([{ text: 'A <img> and *stars*' }]);
  });

  it('gathers a list', () => {
    expect(page.sections[2].blocks).toEqual([
      {
        kind: 'list',
        items: [[{ text: 'Secrets: the scanner failed.' }], [{ text: 'A second thing.' }]],
      },
    ]);
  });
});
