import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  inject,
  input,
  resource,
  signal,
  viewChild,
  afterRenderEffect,
} from '@angular/core';
import { FormField, form, required, submit } from '@angular/forms/signals';
import { Router, RouterLink } from '@angular/router';

import { Api } from '../../core/api/api';
import { signInOptions } from '../../core/api/fn/auth/sign-in-options';
import { SessionStore } from '../../core/auth/session';
import { problemText } from '../../core/problem';
import { Bench } from '../../scene/bench';
import { BenchStore } from '../../scene/bench-store';
import { BALL } from '../../scene/view';

const ERRORS: Record<string, string> = {
  domain: 'Only @coditas.com accounts can sign in.',
  unverified: 'Your provider has not verified that email address.',
  account: 'That address belongs to a different account here. Ask the owner for help.',
  disabled: 'This account has been disabled.',
  invite: 'That invite link is used, expired or meant for another address. Ask for a new one.',
  unavailable: 'The sign-in service cannot be reached. Try again in a moment.',
  expired: 'Your session ended. Sign in again.',
  failed: 'Sign-in did not complete. Try again.',
};

@Component({
  selector: 'app-sign-in',
  imports: [Bench, FormField, RouterLink],
  templateUrl: './sign-in.html',
})
export class SignIn {
  private readonly api = inject(Api);
  private readonly session = inject(SessionStore);
  private readonly router = inject(Router);
  private readonly bench = inject(BenchStore);
  private readonly panel = viewChild.required<ElementRef<HTMLElement>>('panel');

  /** Bound from the query string. */
  readonly invite = input<string>();
  readonly error = input<string>();

  protected readonly options = resource({ loader: () => this.api.invoke(signInOptions) });
  protected readonly failure = signal<string | null>(null);
  protected readonly message = computed(() => {
    const code = this.error();
    return this.failure() ?? (code ? (ERRORS[code] ?? ERRORS['failed']) : null);
  });

  private readonly model = signal({ email: '' });
  protected readonly testForm = form(this.model, (path) => {
    required(path.email, { message: 'Enter an address.' });
  });

  constructor() {
    this.bench.view.set({ ...BALL, mirrored: true });
    // The light leaves the last button, once the ways to sign in are known.
    afterRenderEffect(() => {
      this.options.value();
      const buttons = this.panel().nativeElement.querySelectorAll<HTMLElement>('.btn-main');
      this.bench.from.set(buttons[buttons.length - 1] ?? null);
    });
    inject(DestroyRef).onDestroy(() => this.bench.reset());
  }

  protected loginUrl(provider: string): string {
    const query = new URLSearchParams({ provider });
    const invite = this.invite();
    if (invite) {
      query.set('invite', invite);
    }
    return `/api/v1/auth/login?${query}`;
  }

  protected testSignIn(event: Event): void {
    event.preventDefault();
    submit(this.testForm, async () => {
      this.failure.set(null);
      try {
        await this.session.testSignIn(this.model().email, this.invite() ?? null);
        await this.router.navigate(['/']);
      } catch (error) {
        const code = problemText(error);
        this.failure.set(ERRORS[code] ?? code);
      }
    });
  }
}
