import { HttpErrorResponse } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';

import { Api } from '../api/api';
import { logout } from '../api/fn/auth/logout';
import { testLogin } from '../api/fn/auth/test-login';
import { readMe } from '../api/fn/account/read-me';
import { Me } from '../api/models/me';

/** Who is signed in. The server decides; this only remembers its answer. */
@Injectable({ providedIn: 'root' })
export class SessionStore {
  private readonly api = inject(Api);
  private loading: Promise<void> | null = null;

  readonly me = signal<Me | null>(null);
  readonly unreachable = signal(false);

  load(): Promise<void> {
    return (this.loading ??= this.refresh());
  }

  async refresh(): Promise<void> {
    try {
      this.me.set(await this.api.invoke(readMe));
      this.unreachable.set(false);
    } catch (error) {
      this.me.set(null);
      this.unreachable.set(!(error instanceof HttpErrorResponse && error.status === 401));
    }
  }

  async testSignIn(email: string, invite: string | null): Promise<void> {
    this.me.set(await this.api.invoke(testLogin, { body: { email, invite } }));
  }

  async signOut(): Promise<void> {
    await this.api.invoke(logout);
    this.me.set(null);
  }
}
