import { TestBed } from '@angular/core/testing';

import { accessibilityViolations } from '../testing/axe';
import { FindingStatus, STATUS } from './finding-status';
import { SeverityTag } from './severity-tag';
import { StatusMarker } from './status-marker';

async function marker(status: FindingStatus) {
  const fixture = TestBed.createComponent(StatusMarker);
  fixture.componentRef.setInput('status', status);
  await fixture.whenStable();
  return fixture.nativeElement as HTMLElement;
}

describe('StatusMarker', () => {
  it('draws a different shape for every state, so colour is never needed', async () => {
    const shapes = new Set<string>();
    for (const status of Object.keys(STATUS) as FindingStatus[]) {
      const element = await marker(status);
      shapes.add(element.querySelector('svg')!.innerHTML.replace(/<!--.*?-->/g, ''));
    }

    expect(shapes.size).toBe(4);
  });

  it('always carries the word and hides the drawing from screen readers', async () => {
    const element = await marker('false_positive');

    expect(element.textContent).toContain('False positive');
    expect(element.querySelector('svg')!.getAttribute('aria-hidden')).toBe('true');
    expect(await accessibilityViolations(element)).toEqual([]);
  });
});

describe('SeverityTag', () => {
  it('says the severity in words', async () => {
    const fixture = TestBed.createComponent(SeverityTag);
    fixture.componentRef.setInput('severity', 'critical');
    await fixture.whenStable();

    expect(fixture.nativeElement.textContent).toContain('Critical severity');
  });
});
