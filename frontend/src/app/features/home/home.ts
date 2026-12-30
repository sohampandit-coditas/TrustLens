import { HttpClient } from '@angular/common/http';
import {
  Component,
  DestroyRef,
  ElementRef,
  computed,
  effect,
  inject,
  input,
  resource,
  signal,
  untracked,
  viewChild,
  viewChildren,
} from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { Api } from '../../core/api/api';
import { listChecks } from '../../core/api/fn/checks/list-checks';
import { startCheck } from '../../core/api/fn/checks/start-check';
import { cancelInvestigation } from '../../core/api/fn/codebases/cancel-investigation';
import { startInvestigation } from '../../core/api/fn/codebases/start-investigation';
import { createProject } from '../../core/api/fn/projects/create-project';
import { CheckOut } from '../../core/api/models/check-out';
import { SessionStore } from '../../core/auth/session';
import { CheckFeed } from '../../core/check-feed';
import { checkWords, isOver } from '../../core/check-words';
import { problemText } from '../../core/problem';
import { BenchStore } from '../../scene/bench-store';
import { BALL } from '../../scene/view';
import { ReportStrip } from '../../ui/report-strip';
import { Spectrum } from '../../ui/spectrum';

/** Home, the live check and the result are one screen, so the light starts where you are. */
@Component({
  selector: 'app-home',
  imports: [ReportStrip, RouterLink, Spectrum],
  providers: [CheckFeed],
  templateUrl: './home.html',
})
export class Home {
  private readonly api = inject(Api);
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly bench = inject(BenchStore);
  protected readonly feed = inject(CheckFeed);
  protected readonly me = inject(SessionStore).me;

  /** The check being shown, from `?check=`, so a reload comes back to it. */
  readonly check = input<string>();

  private readonly result = viewChild<ElementRef<HTMLElement>>('result');
  private readonly stage = viewChild<ElementRef<HTMLElement>>('stage');
  private readonly button = viewChild<ElementRef<HTMLElement>>('button');
  private readonly strips = viewChildren<ElementRef<HTMLElement>>('strip');
  protected readonly starting = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly recent = resource({
    params: () => (!this.check() && this.me()?.features.add_codebase ? true : undefined),
    loader: () => this.api.invoke(listChecks, {}),
  });

  protected readonly words = computed(() => {
    const check = this.feed.check();
    return check && checkWords(check, this.feed.lost());
  });
  protected readonly running = computed(() => {
    const status = this.feed.check()?.status;
    return !!status && !isOver(status) && status !== 'purging';
  });

  constructor() {
    effect(() => {
      const id = this.check();
      untracked(() => {
        this.error.set(null);
        if (id) {
          this.feed.open(id);
        } else {
          this.feed.close();
        }
      });
    });
    effect(() => {
      const words = this.words();
      const held = this.feed.lost();
      const checking = this.feed.check()?.double_checked;
      if (!this.check()) {
        this.bench.view.set(BALL);
      } else if (words) {
        const { done, outcome } = words;
        this.bench.view.set({ mode: 'lenses', done, outcome, held, checking });
      }
    });
    // The light leaves "Check it" and lands on the newest report, or crosses the lenses.
    effect(() => {
      const from = this.check() ? this.stage() : this.button();
      const to = this.check() ? this.result() : this.strips()[0];
      this.bench.from.set(from?.nativeElement ?? null);
      this.bench.to.set(to?.nativeElement ?? null);
    });
    inject(DestroyRef).onDestroy(() => this.bench.reset());
  }

  protected summary(check: CheckOut): string {
    const counts = check.counts;
    if (!counts) {
      return isOver(check.status) ? checkWords(check, false).title : 'Checking now';
    }
    const one = counts.problems === 1 ? 'problem' : 'problems';
    const ways = counts.faster === 1 ? 'way' : 'ways';
    return `${counts.problems} ${one}, ${counts.faster} ${ways} to make it faster`;
  }

  protected submit(event: Event, field: HTMLInputElement): void {
    event.preventDefault();
    const repository = field.value.trim();
    if (!repository) {
      this.error.set('Type a repository as owner/repository, for example OWASP/NodeGoat.');
      field.focus();
      return;
    }
    void this.start(async () => {
      const check = await this.api.invoke(startCheck, { body: { repository } });
      return check.id;
    });
  }

  /** A private installation takes a ZIP file instead of a repository name. */
  protected upload(event: Event, field: HTMLInputElement): void {
    event.preventDefault();
    const file = field.files?.[0];
    if (!file) {
      this.error.set('Choose a ZIP file first.');
      field.focus();
      return;
    }
    void this.start(async () => {
      const name = file.name.replace(/\.zip$/i, '').slice(0, 120) || 'Uploaded code';
      const project = await this.api.invoke(createProject, { body: { name } });
      const form = new FormData();
      form.set('archive', file);
      const codebase = await firstValueFrom(
        this.http.post<{ id: string }>(`/api/v1/projects/${project.id}/codebases`, form),
      );
      const investigation = await this.api.invoke(startInvestigation, {
        codebase_id: codebase.id,
        body: { mode: 'scanners_only' },
      });
      return investigation.id;
    });
  }

  protected async stop(): Promise<void> {
    const id = this.check();
    if (!id) {
      return;
    }
    this.error.set(null);
    try {
      await this.api.invoke(cancelInvestigation, { investigation_id: id });
    } catch (error) {
      this.error.set(problemText(error));
    }
    await this.feed.refresh();
  }

  private async start(begin: () => Promise<string>): Promise<void> {
    this.starting.set(true);
    this.error.set(null);
    try {
      const id = await begin();
      await this.router.navigate(['/'], { queryParams: { check: id } });
    } catch (error) {
      this.error.set(problemText(error));
    } finally {
      this.starting.set(false);
    }
  }
}
