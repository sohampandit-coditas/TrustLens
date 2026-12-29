import { TestBed } from '@angular/core/testing';

import { Motion } from '../core/motion';
import { accessibilityViolations } from '../testing/axe';
import { LightFibre } from './light-fibre';
import { StillLight } from './still-light';

function system(reducedMotion: boolean): void {
  window.matchMedia = () => ({ matches: reducedMotion }) as MediaQueryList;
}

async function button() {
  const fixture = TestBed.createComponent(StillLight);
  await fixture.whenStable();
  return { fixture, element: fixture.nativeElement.querySelector('button') as HTMLButtonElement };
}

describe('Still light', () => {
  beforeEach(() => {
    system(false);
    localStorage.clear();
  });
  afterEach(() => document.documentElement.removeAttribute('data-still'));

  it('stops moving light and remembers the choice', async () => {
    const { fixture, element } = await button();

    element.click();
    await fixture.whenStable();

    expect(element.getAttribute('aria-pressed')).toBe('true');
    expect(TestBed.inject(Motion).moving()).toBe(false);
    expect(document.documentElement.hasAttribute('data-still')).toBe(true);
    expect(localStorage.getItem('trustlens.still-light')).toBe('on');
    expect(await accessibilityViolations(fixture.nativeElement)).toEqual([]);
  });

  it('starts still when the choice was remembered', async () => {
    localStorage.setItem('trustlens.still-light', 'on');

    const { element } = await button();

    expect(element.getAttribute('aria-pressed')).toBe('true');
  });

  it('follows a system request for reduced motion and cannot override it', async () => {
    system(true);

    const { element } = await button();

    expect(element.getAttribute('aria-pressed')).toBe('true');
    expect(element.disabled).toBe(true);
  });

  it('stops while the tab is hidden', async () => {
    const hidden = vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const motion = TestBed.inject(Motion);
    expect(motion.moving()).toBe(true);

    hidden.mockReturnValue(true);
    document.dispatchEvent(new Event('visibilitychange'));

    expect(motion.moving()).toBe(false);
    hidden.mockRestore();
  });
});

describe('LightFibre', () => {
  afterEach(() => document.body.replaceChildren());

  function place(id: string, left: number): HTMLElement {
    const element = document.createElement('div');
    element.id = id;
    element.className = 'glass';
    element.getClientRects = () => [{}] as unknown as DOMRectList;
    element.getBoundingClientRect = () => new DOMRect(left, 100, 200, 60);
    document.body.append(element);
    return element;
  }

  it('joins its two ends, lights the plate it enters and is hidden from screen readers', async () => {
    place('a', 0);
    const target = place('b', 400);
    const fixture = TestBed.createComponent(LightFibre);
    fixture.componentRef.setInput('from', '#a');
    fixture.componentRef.setInput('to', '#b');
    await fixture.whenStable();
    const host = fixture.nativeElement as HTMLElement;

    fixture.componentInstance.draw();
    await fixture.whenStable();

    expect(host.getAttribute('aria-hidden')).toBe('true');
    expect(host.querySelector('path')!.getAttribute('d')).toMatch(/^M200 130C.* 400 128$/);
    expect(target.style.getPropertyValue('--lx')).toBe('0px');

    target.getBoundingClientRect = () => new DOMRect(400, -200, 200, 60);
    fixture.componentInstance.draw();
    await fixture.whenStable();

    expect(host.querySelector('path')).toBeNull();

    target.remove();
    fixture.componentInstance.draw();
    await fixture.whenStable();

    expect(host.querySelector('path')).toBeNull();
  });
});
