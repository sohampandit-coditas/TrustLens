import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter, skip } from 'rxjs';

import { SessionStore } from '../core/auth/session';
import { Motion } from '../core/motion';
import { problemText } from '../core/problem';
import { Talk } from '../features/talk/talk';
import { Bench } from '../scene/bench';

/** The header and the shared scene. There is no side menu. */
@Component({
  selector: 'app-shell',
  imports: [Bench, RouterLink, RouterLinkActive, RouterOutlet, Talk],
  templateUrl: './shell.html',
  host: {
    '(keydown.escape)': 'closeMenu(true)',
    '(document:click)': 'clickedElsewhere($event)',
  },
})
export class Shell {
  private readonly router = inject(Router);
  private readonly session = inject(SessionStore);
  private readonly injector = inject(Injector);
  private readonly main = viewChild.required<ElementRef<HTMLElement>>('main');
  private readonly account = viewChild.required<ElementRef<HTMLElement>>('account');
  private readonly menuButton = viewChild.required<ElementRef<HTMLButtonElement>>('menuButton');

  protected readonly motion = inject(Motion);
  protected readonly me = this.session.me;
  protected readonly menuOpen = signal(false);
  protected readonly error = signal<string | null>(null);
  /** Set while a conversation is open. No report means all of them. */
  protected readonly talking = signal<{ report: string | null } | null>(null);

  constructor() {
    // After moving to another screen, put keyboard and screen reader users at its start.
    // Not on the first one: a page that has just loaded keeps focus at the top.
    const navigated = this.router.navigated;
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        skip(navigated ? 0 : 1),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.menuOpen.set(false);
        afterNextRender(() => this.focusMain(), { injector: this.injector });
      });
  }

  /** Inside a report the talk is about it; anywhere else, about all of them. */
  protected talk(): void {
    const open = /^\/report\/([^/?#]+)/.exec(this.router.url)?.[1];
    this.talking.set({ report: open ?? null });
  }

  protected focusMain(event?: Event): void {
    event?.preventDefault();
    this.main().nativeElement.focus({ preventScroll: !event });
  }

  protected closeMenu(refocus = false): void {
    if (this.menuOpen()) {
      this.menuOpen.set(false);
      if (refocus) {
        this.menuButton().nativeElement.focus();
      }
    }
  }

  protected clickedElsewhere(event: Event): void {
    if (!this.account().nativeElement.contains(event.target as Node)) {
      this.closeMenu();
    }
  }

  protected async signOut(): Promise<void> {
    try {
      await this.session.signOut();
      await this.router.navigate(['/sign-in']);
    } catch (error) {
      this.error.set(problemText(error));
    }
  }
}
