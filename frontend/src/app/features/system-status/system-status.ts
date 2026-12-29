import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed } from '@angular/core';
import { RouterLink } from '@angular/router';

import { Backdrop } from '../../ui/backdrop';

type State = 'Checking' | 'Reachable' | 'Not reachable' | 'Unknown';

interface Health {
  status: 'ok';
  database: 'ok';
}

@Component({
  selector: 'app-system-status',
  imports: [Backdrop, RouterLink],
  templateUrl: './system-status.html',
})
export class SystemStatus {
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
