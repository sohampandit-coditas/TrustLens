import { AGENT_SAMPLE_EVENTS } from './agent-sample-events';
import { challengedAt, lastExchange, mountsFrom } from './mounts';
import { SAMPLE_EVENTS } from './sample-events';
import { describe as sentence, findingsFrom } from './state';

const finding = (id: string) => findingsFrom(SAMPLE_EVENTS).find((item) => item.id === id)!;

describe('mounts', () => {
  it('shows the four stages when no agent has joined', () => {
    const mounts = mountsFrom(SAMPLE_EVENTS, finding('load'));

    expect(mounts.map((mount) => mount.label)).toEqual([
      'Scanner',
      'Data flow',
      'AI review',
      'Verification',
    ]);
    expect(mounts.map((mount) => mount.state)).toEqual([
      'Added evidence',
      'No evidence',
      '',
      'Set needs investigation',
    ]);
  });

  it('shows the agents, in two rows, once they have joined', () => {
    const mounts = mountsFrom(AGENT_SAMPLE_EVENTS, finding('path'));

    expect(mounts.filter((mount) => mount.row === 'front')).toHaveLength(4);
    expect(mounts.filter((mount) => mount.row === 'back')).toHaveLength(5);
    expect(mounts.find((mount) => mount.id === 'secrets')!.state).toBe('');
  });

  it('notes only what was done for the finding on the bench', () => {
    const notes = (id: string) =>
      Object.fromEntries(
        mountsFrom(AGENT_SAMPLE_EVENTS, finding(id))
          .filter((mount) => mount.state)
          .map((mount) => [mount.label, mount.state]),
      );

    expect(notes('load')).toEqual({
      Opengrep: 'Added evidence',
      Injection: 'No evidence',
      Verification: 'Set needs investigation',
    });
    expect(notes('html')['Exploitability']).toBe('Refuted a claim');
    expect(Object.values(notes('hash'))).toEqual(['Added evidence']);
  });

  it('lights the mount acting now, keeps earlier ones faint and leaves the rest dark', () => {
    const until = AGENT_SAMPLE_EVENTS.findIndex(
      (event) => event.kind === 'agent_message' && event.finding === 'path',
    );
    const events = AGENT_SAMPLE_EVENTS.slice(0, until + 1);
    const current = findingsFrom(events).find((item) => item.id === 'path')!;
    const mounts = mountsFrom(events, current);

    expect(mounts.filter((mount) => mount.light === 'now').map((mount) => mount.id)).toEqual([
      'verification',
    ]);
    expect(mounts.find((mount) => mount.id === 'opengrep')!.light).toBe('done');
    expect(mounts.find((mount) => mount.id === 'secrets')!.light).toBe('idle');
  });

  it('adds agent events without changing what the findings are', () => {
    expect(findingsFrom(AGENT_SAMPLE_EVENTS)).toEqual(findingsFrom(SAMPLE_EVENTS));
    expect(AGENT_SAMPLE_EVENTS.map((event) => sentence(event)).every(Boolean)).toBe(true);
  });

  it('places the filter and the thread of light only where an event says', () => {
    expect(challengedAt(AGENT_SAMPLE_EVENTS, 'path')).toBe('verify');
    expect(challengedAt(AGENT_SAMPLE_EVENTS, 'sql')).toBeNull();
    expect(lastExchange(AGENT_SAMPLE_EVENTS, 'path')).toEqual({
      from: 'verification',
      to: 'injection',
    });
    expect(lastExchange(SAMPLE_EVENTS, 'path')).toBeNull();
  });
});
