import { DatePipe, DecimalPipe } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { Component, DestroyRef, OnInit, inject, input, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { Api } from '../../core/api/api';
import { addCodebase } from '../../core/api/fn/codebases/add-codebase';
import { cancelInvestigation } from '../../core/api/fn/codebases/cancel-investigation';
import { listCodebases } from '../../core/api/fn/codebases/list-codebases';
import { startInvestigation } from '../../core/api/fn/codebases/start-investigation';
import { CodebaseOut } from '../../core/api/models/codebase-out';
import { problemText } from '../../core/problem';

const POLL_MS = 2000;
/** How each language is written; the scanner sends plain lower-case keys. */
const LANGUAGE_NAMES: Record<string, string> = {
  javascript: 'JavaScript',
  typescript: 'TypeScript',
  csharp: 'C#',
  python: 'Python',
  java: 'Java',
  go: 'Go',
  ruby: 'Ruby',
  rust: 'Rust',
  php: 'PHP',
  html: 'HTML',
  css: 'CSS',
  sql: 'SQL',
  shell: 'Shell',
  json: 'JSON',
  yaml: 'YAML',
  toml: 'TOML',
  xml: 'XML',
  markdown: 'Markdown',
};
const UPLOAD_LIMIT = 50 * 1024 * 1024;

export interface State {
  text: string;
  /** Something is still going to change without the user doing anything. */
  busy: boolean;
  canStart: boolean;
  canCancel: boolean;
}

/** One sentence for where a codebase stands, and what can be done about it. */
export function stateOf(code: CodebaseOut): State {
  const run = code.investigation;
  const state = (text: string, more: Partial<State> = {}): State => ({
    text,
    busy: false,
    canStart: false,
    canCancel: false,
    ...more,
  });
  if (code.status === 'rejected') return state(`Refused. ${code.reason ?? ''}`.trim());

  const running = run?.status === 'queued' || run?.status === 'scanning';
  if (code.status === 'waiting') {
    return state(code.reason ?? 'Waiting for GitHub.', {
      busy: true,
      canCancel: running,
      canStart: !running,
    });
  }
  if (run?.status === 'queued') {
    return state('Waiting for the scanner.', { busy: true, canCancel: true });
  }
  if (run?.status === 'scanning') {
    return state('Reading the code.', { busy: true, canCancel: true });
  }
  if (run?.status === 'complete_with_gaps')
    return state('Code read. Some things were not checked.');
  if (run?.status === 'failed') {
    return state(`Stopped. ${run.reason ?? ''}`.trim(), { canStart: code.status === 'queued' });
  }
  if (run?.status === 'cancelled')
    return state('Cancelled.', { canStart: code.status === 'queued' });
  return state('Added, not read yet.', { canStart: true });
}

/** The code inside one project: adding it, and what the scanner found in it. */
@Component({
  selector: 'app-project-code',
  imports: [DatePipe, DecimalPipe],
  templateUrl: './project-code.html',
})
export class ProjectCode implements OnInit {
  private readonly api = inject(Api);
  private readonly http = inject(HttpClient);

  readonly projectId = input.required<string>();
  readonly projectName = input.required<string>();
  readonly intake = input.required<'github' | 'zip'>();

  protected readonly codebases = signal<CodebaseOut[]>([]);
  protected readonly adding = signal(false);
  protected readonly sending = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly stateOf = stateOf;

  private timer: ReturnType<typeof setTimeout> | undefined;
  private destroyed = false;

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      clearTimeout(this.timer);
    });
  }

  ngOnInit(): void {
    void this.attempt(() => this.load());
  }

  protected languages(languages: Record<string, number>): string {
    return Object.entries(languages)
      .sort(([, a], [, b]) => b - a)
      .slice(0, 3)
      .map(([name]) => LANGUAGE_NAMES[name] ?? name)
      .join(', ');
  }

  protected async addRepository(event: Event, repository: string, ref: string): Promise<void> {
    event.preventDefault();
    if (!repository.trim()) {
      this.error.set('Enter a repository as owner/repository.');
      return;
    }
    await this.send(() =>
      this.api.invoke(addCodebase, {
        project_id: this.projectId(),
        'Idempotency-Key': crypto.randomUUID(),
        body: { repository: repository.trim(), ref: ref.trim() || null },
      }),
    );
  }

  protected async addArchive(event: Event, files: FileList | null): Promise<void> {
    event.preventDefault();
    const file = files?.[0];
    if (!file) {
      this.error.set('Choose a ZIP file.');
      return;
    }
    if (file.size > UPLOAD_LIMIT) {
      this.error.set('The ZIP is larger than 50 MB.');
      return;
    }
    const body = new FormData();
    body.append('archive', file);
    await this.send(() =>
      firstValueFrom(
        this.http.post<CodebaseOut>(`/api/v1/projects/${this.projectId()}/codebases`, body, {
          headers: { 'Idempotency-Key': crypto.randomUUID() },
        }),
      ),
    );
  }

  protected async start(code: CodebaseOut): Promise<void> {
    await this.attempt(async () => {
      await this.begin(code.id);
      await this.load();
    });
  }

  protected async cancel(code: CodebaseOut): Promise<void> {
    const id = code.investigation?.id;
    if (!id) return;
    await this.attempt(async () => {
      await this.api.invoke(cancelInvestigation, { investigation_id: id });
      await this.load();
    });
  }

  /** Adding code also starts reading it: that is why it was added. */
  private async send(add: () => Promise<CodebaseOut>): Promise<void> {
    this.sending.set(true);
    await this.attempt(async () => {
      const code = await add();
      this.adding.set(false);
      try {
        await this.begin(code.id);
      } finally {
        await this.load();
      }
    });
    this.sending.set(false);
  }

  private begin(codebaseId: string): Promise<unknown> {
    return this.api.invoke(startInvestigation, {
      codebase_id: codebaseId,
      body: { mode: 'scanners_only' },
    });
  }

  private async load(): Promise<void> {
    clearTimeout(this.timer);
    const page = await this.api.invoke(listCodebases, { project_id: this.projectId(), limit: 5 });
    this.codebases.set(page.items);
    if (!this.destroyed && page.items.some((code) => stateOf(code).busy)) {
      this.timer = setTimeout(() => void this.attempt(() => this.load()), POLL_MS);
    }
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
