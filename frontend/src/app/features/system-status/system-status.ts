import { HttpErrorResponse, httpResource } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  computed,
  effect,
  inject,
  viewChild,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { Bench } from '../../scene/bench';
import { BenchStore } from '../../scene/bench-store';

type State = 'Checking' | 'Reachable' | 'Not reachable' | 'Unknown';

interface Health {
  status: 'ok';
  database: 'ok';
}

@Component({
  selector: 'app-system-status',
  imports: [Bench, RouterLink],
  templateUrl: './system-status.html',
})
export class SystemStatus {
  private readonly button = viewChild.required<ElementRef<HTMLElement>>('button');
  private readonly main = viewChild.required<ElementRef<HTMLElement>>('main');
  protected readonly health = httpResource<Health>(() => '/api/v1/health');

  protected readonly checks = computed<{ name: string; state: State }[]>(() => {
    const [api, database] = this.states();
    return [
      { name: 'API', state: api },
      { name: 'Database', state: database },
    ];
  });

  protected readonly advice = computed(() => {
    const [api, database] = this.states();
    if (api === 'Not reachable') {
      return 'Start TrustLens with ./scripts/start.sh, then check again.';
    }
    if (database === 'Not reachable') {
      return 'Check that PostgreSQL is running in WSL (pg_lsclusters), then check again.';
    }
    return null;
  });

  constructor() {
    const bench = inject(BenchStore);
    effect(() => bench.from.set(this.button().nativeElement));
    inject(DestroyRef).onDestroy(() => bench.reset());
    // Coming from another screen, keyboard and screen reader users start here, as in the shell.
    if (inject(Router).navigated) {
      afterNextRender(() => this.main().nativeElement.focus({ preventScroll: true }));
    }
  }

  private states(): [api: State, database: State] {
    if (this.health.isLoading()) {
      return ['Checking', 'Checking'];
    }
    const error = this.health.error();
    if (!error) {
      return ['Reachable', 'Reachable'];
    }
    // The API answers 503 itself when it is up but cannot reach PostgreSQL.
    return error instanceof HttpErrorResponse && error.status === 503
      ? ['Reachable', 'Not reachable']
      : ['Not reachable', 'Unknown'];
  }
}
