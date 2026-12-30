import { DatePipe } from '@angular/common';
import {
  Component,
  DestroyRef,
  ElementRef,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { FormField, form, required, submit } from '@angular/forms/signals';

import { Api } from '../../core/api/api';
import { createInvite } from '../../core/api/fn/invites/create-invite';
import { listInvites } from '../../core/api/fn/invites/list-invites';
import { CreatedInvite } from '../../core/api/models/created-invite';
import { InviteSummary } from '../../core/api/models/invite-summary';
import { problemText } from '../../core/problem';
import { BenchStore } from '../../scene/bench-store';

const STATES = { pending: 'Waiting', accepted: 'Accepted', expired: 'Expired' } as const;

@Component({
  selector: 'app-people',
  imports: [DatePipe, FormField],
  templateUrl: './people.html',
})
export class People {
  private readonly api = inject(Api);
  private readonly button = viewChild.required<ElementRef<HTMLElement>>('button');
  protected readonly states = STATES;

  protected readonly invites = signal<InviteSummary[]>([]);
  protected readonly nextCursor = signal<string | null>(null);
  protected readonly loaded = signal(false);
  protected readonly created = signal<CreatedInvite | null>(null);
  protected readonly copied = signal(false);
  protected readonly error = signal<string | null>(null);

  private readonly model = signal({ email: '' });
  protected readonly inviteForm = form(this.model, (path) => {
    required(path.email, { message: 'Enter an address.' });
  });

  constructor() {
    const bench = inject(BenchStore);
    effect(() => bench.from.set(this.button().nativeElement));
    inject(DestroyRef).onDestroy(() => bench.reset());
    void this.load();
  }

  protected async load(cursor: string | null = null): Promise<void> {
    await this.attempt(async () => {
      const page = await this.api.invoke(listInvites, { cursor });
      this.invites.update((items) => (cursor ? [...items, ...page.items] : page.items));
      this.nextCursor.set(page.next_cursor ?? null);
      this.loaded.set(true);
    });
  }

  protected invite(event: Event): void {
    event.preventDefault();
    submit(this.inviteForm, () =>
      this.attempt(async () => {
        this.created.set(null);
        this.copied.set(false);
        this.created.set(await this.api.invoke(createInvite, { body: this.model() }));
        this.inviteForm().reset({ email: '' });
        await this.load();
      }),
    );
  }

  protected async copy(link: string): Promise<void> {
    await this.attempt(async () => {
      await navigator.clipboard.writeText(link);
      this.copied.set(true);
    });
  }

  private async attempt(action: () => Promise<void>): Promise<void> {
    this.error.set(null);
    try {
      await action();
    } catch (error) {
      this.error.set(problemText(error));
    }
  }
}
