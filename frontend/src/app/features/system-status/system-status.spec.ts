import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { SystemStatus } from './system-status';

async function render(respond: (http: HttpTestingController) => void) {
  TestBed.configureTestingModule({
    providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
  });
  const fixture = TestBed.createComponent(SystemStatus);
  TestBed.tick();
  respond(TestBed.inject(HttpTestingController));
  await fixture.whenStable();

  const element = fixture.nativeElement as HTMLElement;
  return {
    states: [...element.querySelectorAll('dd')].map((dd) => dd.textContent?.trim()),
    text: element.textContent ?? '',
  };
}

describe('SystemStatus', () => {
  it('reports both as reachable when the health check succeeds', async () => {
    const page = await render((http) =>
      http.expectOne('/api/v1/health').flush({ status: 'ok', database: 'ok' }),
    );

    expect(page.states).toEqual(['Reachable', 'Reachable']);
  });

  it('blames the database when the API answers 503', async () => {
    const page = await render((http) =>
      http.expectOne('/api/v1/health').flush({}, { status: 503, statusText: 'Unavailable' }),
    );

    expect(page.states).toEqual(['Reachable', 'Not reachable']);
    expect(page.text).toContain('pg_lsclusters');
  });

  it('does not guess the database state when the API is down', async () => {
    const page = await render((http) =>
      http.expectOne('/api/v1/health').error(new ProgressEvent('error')),
    );

    expect(page.states).toEqual(['Not reachable', 'Unknown']);
    expect(page.text).toContain('./scripts/start.sh');
  });
});
