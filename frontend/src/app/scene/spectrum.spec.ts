import { readReport } from '../features/report/markdown';
import { BANDS, across, spectrumOf } from './spectrum';

const entry = (title: string, label: string) => [`### ${title}`, '', label, ''];
const REPORT = [
  '# TrustLens report: o/r',
  '## 1 problem to fix',
  ...entry('User input runs as code', 'Severity: Critical. `a.js`, line 3'),
  '## 1 way to make it faster',
  ...entry('A query runs inside a loop', 'Expected effect: Large. Not measured. `b.py`, line 9'),
  '## 1 worth a look',
  ...entry('A key is written in the code', 'Severity: Critical. `c.py`, line 1'),
  '## False alarms removed',
  ...entry('Not a problem', '`d.py`, line 2'),
].join('\n');

describe('spectrumOf', () => {
  const lines = spectrumOf(readReport(REPORT));

  it('puts each finding in the band for its severity, and leaves false alarms out', () => {
    expect(lines.map((line) => line.level)).toEqual(['critical', 'faster', 'look']);
    for (const line of lines) {
      const band = BANDS.find((item) => item.level === line.level)!;
      expect(line.x).toBeGreaterThan(band.start);
      expect(line.x).toBeLessThan(band.end);
    }
  });

  it('gives the same finding the same place every time', () =>
    expect(spectrumOf(readReport(REPORT)).map((line) => line.x)).toEqual(
      lines.map((line) => line.x),
    ));
});

it('keeps wavelengths in order across a spectrum', () => {
  const places = [405, 440, 470, 520, 575, 600, 640, 690].map(across);
  expect(places).toEqual([...places].sort((a, b) => a - b));
  expect(places[0]).toBe(0);
  expect(places.at(-1)).toBeCloseTo(1);
});
