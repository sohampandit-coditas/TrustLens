import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';

import { CodebaseOut } from '../../core/api/models/codebase-out';
import { accessibilityViolations } from '../../testing/axe';
import { ProjectCode, stateOf } from './project-code';

const investigation = (status: string, more: object = {}) => ({
  id: 'i1',
  codebase_id: 'c1',
  mode: 'scanners_only' as const,
  status,
  reason: null,
  gaps: [],
  created_at: '2026-12-29T10:00:00Z',
  updated_at: '2026-12-29T10:00:00Z',
  ...more,
});

const code = (more: Partial<CodebaseOut> = {}): CodebaseOut => ({
  id: 'c1',
  origin: 'github_public',
  status: 'ready',
  reason: null,
  repository: 'OWASP/NodeGoat',
  ref: 'master',
  commit: 'c5cb68a7084e4ae7dcc60e6a98768720a81841e8',
  licence: 'Apache-2.0',
  retry_at: null,
  created_at: '2026-12-29T10:00:00Z',
  summary: null,
  investigation: null,
  ...more,
});

describe('stateOf', () => {
  it('never calls a finished read clean', () => {
    const state = stateOf(code({ investigation: investigation('complete_with_gaps') }));

    expect(state.text).toBe('Code read. Some things were not checked.');
    expect(state.busy).toBe(false);
  });

  it('keeps checking while the scanner has work, and offers to cancel', () => {
    for (const status of ['queued', 'scanning']) {
      const state = stateOf(code({ status: 'queued', investigation: investigation(status) }));

      expect([state.busy, state.canCancel, state.canStart]).toEqual([true, true, false]);
    }
  });

  it('gives the reason for a refusal and offers nothing', () => {
    const state = stateOf(code({ status: 'rejected', reason: 'It holds a symbolic link.' }));

    expect(state.text).toBe('Refused. It holds a symbolic link.');
    expect(state.canStart).toBe(false);
  });

  it('offers another try after a failure', () => {
    const state = stateOf(
      code({ status: 'queued', investigation: investigation('failed', { reason: 'Timed out.' }) }),
    );

    expect([state.text, state.canStart]).toEqual(['Stopped. Timed out.', true]);
  });
});

describe('ProjectCode', () => {
  function render(intake: 'github' | 'zip') {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const fixture = TestBed.createComponent(ProjectCode);
    fixture.componentRef.setInput('projectId', 'p1');
    fixture.componentRef.setInput('projectName', 'Payments');
    fixture.componentRef.setInput('intake', intake);
    fixture.detectChanges();
    return { fixture, http: TestBed.inject(HttpTestingController) };
  }

  async function open(intake: 'github' | 'zip', items: CodebaseOut[] = []) {
    const { fixture, http } = render(intake);
    http.expectOne((r) => r.url.endsWith('/codebases')).flush({ items, next_cursor: null });
    await fixture.whenStable();
    const page = fixture.nativeElement as HTMLElement;
    page.querySelector<HTMLButtonElement>('[aria-label="Add code to Payments"]')!.click();
    await fixture.whenStable();
    return page;
  }

  it('asks for a repository name on the public installation, never a file', async () => {
    const page = await open('github');

    expect(page.textContent).toContain('GitHub repository');
    expect(page.querySelector('input[type=file]')).toBeNull();
    expect(await accessibilityViolations(page)).toEqual([]);
  });

  it('asks for a ZIP on a private installation, never a repository', async () => {
    const page = await open('zip');

    expect(page.querySelector('input[type=file]')).not.toBeNull();
    expect(page.textContent).not.toContain('GitHub repository');
    expect(await accessibilityViolations(page)).toEqual([]);
  });

  it('shows what was found and what was not checked', async () => {
    const page = await open('github', [
      code({
        summary: {
          file_count: 111,
          line_count: 42046,
          languages: { css: 4, javascript: 50 },
          frameworks: ['Express'],
          symbol_count: 233,
          secret_count: 3,
        },
        investigation: investigation('complete_with_gaps', { gaps: ['No scanners have run yet.'] }),
      }),
    ]);

    expect(page.textContent).toContain('javascript, css');
    expect(page.textContent).toContain('3 found and blanked out');
    expect(page.textContent).toContain('No scanners have run yet.');
    expect(await accessibilityViolations(page)).toEqual([]);
  });
});
