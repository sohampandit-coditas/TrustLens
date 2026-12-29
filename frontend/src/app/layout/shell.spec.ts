import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';

import { SessionStore } from '../core/auth/session';
import { Role } from '../core/api/models/role';
import { Shell } from './shell';

@Component({ template: '<h1>A screen</h1>' })
class Screen {}

async function open(role: Role) {
  TestBed.configureTestingModule({
    providers: [
      provideHttpClient(),
      provideHttpClientTesting(),
      provideRouter([
        {
          path: '',
          component: Shell,
          children: [
            { path: '', component: Screen },
            { path: 'projects', component: Screen },
          ],
        },
      ]),
    ],
  });
  TestBed.inject(SessionStore).me.set({
    id: '1',
    email: 'someone@coditas.com',
    display_name: 'Someone',
    role,
    features: {
      add_codebase: role !== 'viewer',
      invite: role === 'owner',
      intake: 'github',
    },
  });
  const harness = await RouterTestingHarness.create('/');
  // Focus only moves between elements that are in the document.
  document.body.append(harness.fixture.nativeElement);
  const element = harness.fixture.nativeElement as HTMLElement;
  const menu = element.querySelector<HTMLButtonElement>('[aria-controls="navigation"]')!;
  const main = element.querySelector<HTMLElement>('main')!;
  return { harness, element, menu, main };
}

function linkTexts(element: HTMLElement): string[] {
  return [...element.querySelectorAll('nav a')].map((a) => a.textContent!.trim());
}

describe('Shell', () => {
  afterEach(() => document.body.replaceChildren());

  it('offers only the screens the role can use', async () => {
    const { element } = await open('viewer');

    expect(linkTexts(element)).toEqual(['Command Centre', 'Design gallery', 'System status']);
  });

  it('shows the owner every screen', async () => {
    const { element } = await open('owner');

    expect(linkTexts(element)).toEqual([
      'Command Centre',
      'Projects',
      'People',
      'Design gallery',
      'System status',
    ]);
  });

  it('lets a keyboard user skip the navigation', async () => {
    const { element, main } = await open('member');

    element.querySelector<HTMLAnchorElement>('a[href="#main"]')!.click();

    expect(document.activeElement).toBe(main);
  });

  it('closes the menu on Escape and returns focus to its button', async () => {
    const { harness, element, menu } = await open('member');
    menu.click();
    await harness.fixture.whenStable();
    expect(menu.getAttribute('aria-expanded')).toBe('true');

    element
      .querySelector('nav a')!
      .dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await harness.fixture.whenStable();

    expect(menu.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(menu);
  });

  it('moves focus to the new screen after navigating', async () => {
    const { harness, main } = await open('member');

    await TestBed.inject(Router).navigateByUrl('/projects');
    await harness.fixture.whenStable();

    expect(document.activeElement).toBe(main);
  });
});
