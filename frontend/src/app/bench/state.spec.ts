import { beamFor, reachesSink } from './beam';
import { SAMPLE_EVENTS } from './sample-events';
import { describe as sentence, findingsFrom } from './state';

const finished = () => findingsFrom(SAMPLE_EVENTS);
const byId = (id: string) => finished().find((finding) => finding.id === id)!;

describe('bench state', () => {
  it('draws nothing before anything has happened', () => {
    expect(findingsFrom([])).toEqual([]);
  });

  it('reaches every state from the sample events', () => {
    expect(finished().map((finding) => finding.status)).toEqual([
      'validated',
      'validated',
      'needs_investigation',
      'false_positive',
      'detected',
    ]);
  });

  it('shows only what the events so far say', () => {
    const opened = findingsFrom(SAMPLE_EVENTS.slice(0, 5));

    expect(opened.every((finding) => finding.status === 'detected')).toBe(true);
    expect(opened.every((finding) => finding.evidence.size === 0)).toBe(true);
  });

  it('ignores an event about a finding that was never opened', () => {
    expect(findingsFrom([SAMPLE_EVENTS[5]])).toEqual([]);
  });

  it('gives every event a sentence', () => {
    expect(SAMPLE_EVENTS.map((event) => sentence(event)).every((text) => text.length > 20)).toBe(
      true,
    );
  });
});

describe('beam shapes', () => {
  it('takes an untested claim only as far as it has been looked at', () => {
    const { segments } = beamFor(byId('hash'));

    expect(segments.map((segment) => segment.texture)).toEqual(['diffuse']);
    expect(reachesSink(byId('hash'))).toBe(false);
    expect(reachesSink(byId('load'))).toBe(true);
  });

  it('breaks the path where evidence is missing', () => {
    const { segments } = beamFor(byId('load'));
    const gaps = segments.slice(1).filter((segment, i) => segment.from > segments[i].to);

    expect(gaps).toHaveLength(1);
  });

  it('sharpens a validated path and colours it by the light added', () => {
    const { segments } = beamFor(byId('path'));

    expect(segments.every((segment) => segment.texture === 'sharp')).toBe(true);
    expect(segments.map((segment) => segment.light)).toEqual([
      'scanner',
      'scanner',
      'trace',
      'ai',
      'ai',
    ]);
  });

  it('draws the first finding as a sharp blue beam once the trace is in', () => {
    const { segments } = beamFor(byId('sql'));

    expect(segments.every((segment) => segment.texture === 'sharp')).toBe(true);
    expect(segments.at(-1)!.light).toBe('trace');
  });

  it('stops and scatters a false positive at the lens that refuted it', () => {
    const beam = beamFor(byId('html'));

    expect(beam.scatterAt).toBe(beam.segments.at(-1)!.to);
    expect(beam.scatterAt).toBeLessThan(0.9);
  });
});
