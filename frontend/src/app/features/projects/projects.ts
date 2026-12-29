import { Component, inject, signal } from '@angular/core';
import { FormField, form, maxLength, required, submit } from '@angular/forms/signals';
import { DatePipe } from '@angular/common';

import { Api } from '../../core/api/api';
import { readScanner } from '../../core/api/fn/codebases/read-scanner';
import { createProject } from '../../core/api/fn/projects/create-project';
import { deleteProject } from '../../core/api/fn/projects/delete-project';
import { listProjects } from '../../core/api/fn/projects/list-projects';
import { renameProject } from '../../core/api/fn/projects/rename-project';
import { ProjectOut } from '../../core/api/models/project-out';
import { ScannerState } from '../../core/api/models/scanner-state';
import { SessionStore } from '../../core/auth/session';
import { problemText } from '../../core/problem';
import { ProjectCode } from './project-code';

@Component({
  selector: 'app-projects',
  imports: [DatePipe, FormField, ProjectCode],
  templateUrl: './projects.html',
})
export class Projects {
  private readonly api = inject(Api);
  protected readonly me = inject(SessionStore).me;
  protected readonly scanner = signal<ScannerState | null>(null);

  protected readonly projects = signal<ProjectOut[]>([]);
  protected readonly nextCursor = signal<string | null>(null);
  protected readonly loaded = signal(false);
  protected readonly error = signal<string | null>(null);
  /** The row being renamed or confirmed for deletion. */
  protected readonly editing = signal<{ id: string; mode: 'rename' | 'delete' } | null>(null);

  private readonly model = signal({ name: '' });
  protected readonly createForm = form(this.model, (path) => {
    required(path.name, { message: 'Give the project a name.' });
    maxLength(path.name, 120, { message: 'Use 120 characters or fewer.' });
  });

  constructor() {
    void this.load();
    void this.attempt(async () => this.scanner.set(await this.api.invoke(readScanner)));
  }

  protected async load(cursor: string | null = null): Promise<void> {
    await this.attempt(async () => {
      const page = await this.api.invoke(listProjects, { cursor });
      this.projects.update((items) => (cursor ? [...items, ...page.items] : page.items));
      this.nextCursor.set(page.next_cursor ?? null);
      this.loaded.set(true);
    });
  }

  protected create(event: Event): void {
    event.preventDefault();
    submit(this.createForm, () =>
      this.attempt(async () => {
        const project = await this.api.invoke(createProject, { body: this.model() });
        this.projects.update((items) => [project, ...items]);
        this.createForm().reset({ name: '' });
      }),
    );
  }

  protected async rename(event: Event, project: ProjectOut, name: string): Promise<void> {
    event.preventDefault();
    await this.attempt(async () => {
      const renamed = await this.api.invoke(renameProject, {
        project_id: project.id,
        body: { name },
      });
      this.projects.update((items) => items.map((i) => (i.id === renamed.id ? renamed : i)));
      this.editing.set(null);
    });
  }

  protected async remove(project: ProjectOut): Promise<void> {
    await this.attempt(async () => {
      await this.api.invoke(deleteProject, { project_id: project.id });
      this.projects.update((items) => items.filter((i) => i.id !== project.id));
      this.editing.set(null);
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
