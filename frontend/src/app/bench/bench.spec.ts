import { TestBed } from '@angular/core/testing';

import { accessibilityViolations } from '../testing/axe';
import { Bench } from './bench';
import { SAMPLE_EVENTS } from './sample-events';

function preferences(matching: string[]): void {
  window.matchMedia = (query: string) =>
    ({ matches: matching.some((part) => query.includes(part)) }) as MediaQueryList;
}

async function render() {
  const fixture = TestBed.createComponent(Bench);
  fixture.componentRef.setInput('events', SAMPLE_EVENTS);
  fixture.componentRef.setInput('label', 'Sample events, not real findings');
  document.body.append(fixture.nativeElement);
  await fixture.whenStable();
  const element = fixture.nativeElement as HTMLElement;
  const click = async (selector: string) => {
    element.querySelector<HTMLElement>(selector)!.click();
    await fixture.whenStable();
  };
  const button = (text: string) =>
    [...element.querySelectorAll('button')].find((b) => b.textContent!.trim() === text)!;
  return { fixture, element, click, button };
}

const view = (element: HTMLElement) =>
  element.querySelector<HTMLInputElement>('input[name="bench-view"]:checked')!.value;

describe('Bench', () => {
  beforeEach(() => preferences(['reduced-motion']));
  afterEach(() => document.body.replaceChildren());

  it('uses the 2D view when less motion is asked for', async () => {
    const { element } = await render();

    expect(view(element)).toBe('2d');
    expect(element.querySelector('app-bench-3d')).toBeNull();
  });

  it('keeps the sample label on screen', async () => {
    const { element } = await render();

    expect(element.textContent).toContain('Sample events, not real findings');
  });

  it('names all five states in words in the 2D and text views', async () => {
    const words = ['Reproduced', 'Validated', 'Needs investigation', 'False positive', 'Detected'];
    const { element, click } = await render();
    const named = () =>
      [...element.querySelectorAll('li app-status-marker')].map((m) => m.textContent!.trim());

    expect(named()).toEqual(words);
    await click('input[value="text"]');
    expect(named()).toEqual(words);
  });

  it('opens a finding from its row and lists its events', async () => {
    const { element, click } = await render();

    await click('app-bench-2d button');

    const events = element.querySelectorAll('[aria-label="Events for this finding"] li');
    expect(events.length).toBeGreaterThan(1);
    expect(element.querySelector('h3')!.textContent).toContain('SQL built from request input');
  });

  it('steps back and forward through the events', async () => {
    const { fixture, element, button } = await render();
    const timeline = () => element.querySelector<HTMLInputElement>('input[type="range"]')!;

    button('Back').click();
    await fixture.whenStable();

    expect(timeline().getAttribute('aria-valuetext')).toBe(
      `Event ${SAMPLE_EVENTS.length - 1} of ${SAMPLE_EVENTS.length}`,
    );
    button('Next').click();
    await fixture.whenStable();
    expect(button('Next').disabled).toBe(true);
  });

  it('has no accessibility violations in the 2D and text views', async () => {
    const { element, click } = await render();

    await click('app-bench-2d button');
    expect(await accessibilityViolations(element)).toEqual([]);
    await click('input[value="text"]');
    expect(await accessibilityViolations(element)).toEqual([]);
  });
});
