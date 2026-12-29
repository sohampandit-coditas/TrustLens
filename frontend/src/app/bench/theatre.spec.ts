import { TestBed } from '@angular/core/testing';

import { FindingMenu } from '../layout/finding-menu';
import { accessibilityViolations } from '../testing/axe';
import { AGENT_SAMPLE_EVENTS } from './agent-sample-events';
import { Bench } from './bench';
import { Exchange } from './exchange';
import { mountsFrom } from './mounts';
import { findingsFrom } from './state';
import { Timeline } from './timeline';

const finding = findingsFrom(AGENT_SAMPLE_EVENTS).find((item) => item.id === 'path')!;
const events = AGENT_SAMPLE_EVENTS.flatMap((event) =>
  'finding' in event && event.finding === 'path' ? [event] : [],
);

describe('Exchange', () => {
  it('tells the argument in the agents’ own messages, each with a shape of light', async () => {
    const fixture = TestBed.createComponent(Exchange);
    fixture.componentRef.setInput('events', events);
    fixture.componentRef.setInput('mounts', mountsFrom(AGENT_SAMPLE_EVENTS, finding));
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;

    const text = element.textContent!;
    expect(text).toContain('Verification challenges');
    expect(text).toContain('Injection answers');
    expect(text).not.toContain('adds evidence');
    expect(
      [...element.querySelectorAll('svg')].map((svg) => svg.getAttribute('data-shape')),
    ).toEqual(['claim', 'challenge', 'answer', 'verdict', 'verdict']);
    expect(await accessibilityViolations(element)).toEqual([]);
  });
});

describe('Timeline', () => {
  async function render(count: number) {
    const fixture = TestBed.createComponent(Timeline);
    fixture.componentRef.setInput('events', AGENT_SAMPLE_EVENTS);
    fixture.componentRef.setInput('count', count);
    fixture.componentRef.setInput('finding', 'path');
    await fixture.whenStable();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }

  it('marks only the turns that have happened', async () => {
    const before = await render(14);
    const after = await render(AGENT_SAMPLE_EVENTS.length);

    expect(before.element.textContent).not.toContain('Validated');
    expect(after.element.textContent).toContain('Validated');
  });

  it('is scrubbed from the keyboard and names its position', async () => {
    const { fixture, element } = await render(20);
    const sought: number[] = [];
    fixture.componentInstance.seek.subscribe((count) => sought.push(count));
    const range = element.querySelector<HTMLInputElement>('input[type="range"]')!;

    range.value = '12';
    range.dispatchEvent(new Event('input'));

    expect(sought).toEqual([12]);
    expect(range.getAttribute('aria-valuetext')).toBe(`Event 20 of ${AGENT_SAMPLE_EVENTS.length}`);
    expect(await accessibilityViolations(element)).toEqual([]);
  });
});

describe('Theatre', () => {
  beforeEach(() => {
    localStorage.clear();
    window.matchMedia = () => ({ matches: false }) as MediaQueryList;
  });
  afterEach(() => document.body.replaceChildren());

  it('lists its findings in the menu and takes them away when it closes', async () => {
    const fixture = TestBed.createComponent(Bench);
    fixture.componentRef.setInput('events', AGENT_SAMPLE_EVENTS);
    fixture.componentRef.setInput('heading', 'Sample project');
    await fixture.whenStable();
    const menu = TestBed.inject(FindingMenu);

    expect(menu.list()!.findings).toHaveLength(5);
    expect(menu.list()!.selected).toBe('sql');
    menu.list()!.select('load');
    await fixture.whenStable();
    expect(fixture.nativeElement.querySelector('h3').textContent).toContain('deserialised');

    fixture.destroy();
    expect(menu.list()).toBeNull();
  });

  it('says the stage, statuses and lens lines as they were at the step shown', async () => {
    const fixture = TestBed.createComponent(Bench);
    fixture.componentRef.setInput('events', AGENT_SAMPLE_EVENTS);
    document.body.append(fixture.nativeElement);
    await fixture.whenStable();
    const element = fixture.nativeElement as HTMLElement;
    const stage = () => element.querySelector('[data-testid="stage"]')!.textContent;
    const scrub = async (count: number) => {
      const range = element.querySelector<HTMLInputElement>('input[type="range"]')!;
      range.value = String(count);
      range.dispatchEvent(new Event('input'));
      await fixture.whenStable();
    };
    const challenge = AGENT_SAMPLE_EVENTS.findIndex((event) => event.kind === 'challenged');

    expect(stage()).toBe('Complete');

    await scrub(challenge);
    expect(stage()).toBe('Investigating');
    expect(
      TestBed.inject(FindingMenu)
        .list()!
        .findings.map((item) => item.status),
    ).toEqual(Array(5).fill('detected'));
    expect(element.textContent).toContain(`Step ${challenge} of ${AGENT_SAMPLE_EVENTS.length}`);

    await scrub(challenge + 2);
    expect(stage()).toBe('Verifying');
  });

  it('keeps the agents on the rail when replay starts from the beginning', async () => {
    vi.useFakeTimers();
    const fixture = TestBed.createComponent(Bench);
    fixture.componentRef.setInput('events', AGENT_SAMPLE_EVENTS);
    document.body.append(fixture.nativeElement);
    const element = fixture.nativeElement as HTMLElement;
    fixture.detectChanges();

    [...element.querySelectorAll('button')]
      .find((b) => b.textContent!.trim() === 'Replay')!
      .click();
    fixture.detectChanges();

    expect(element.textContent).toContain(`Step 9 of ${AGENT_SAMPLE_EVENTS.length}`);
    fixture.destroy();
    vi.useRealTimers();
  });
});
