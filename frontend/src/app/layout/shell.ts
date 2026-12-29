import {
  Component,
  ElementRef,
  Injector,
  afterNextRender,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { filter } from 'rxjs';

import { SessionStore } from '../core/auth/session';
import { problemText } from '../core/problem';

const ROLES = { owner: 'Owner', member: 'Member', viewer: 'Not invited yet' } as const;

@Component({
  selector: 'app-shell',
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  templateUrl: './shell.html',
  host: { '(keydown.escape)': 'closeMenu()' },
})
export class Shell {
  private readonly router = inject(Router);
  private readonly session = inject(SessionStore);
  private readonly injector = inject(Injector);
  private readonly main = viewChild.required<ElementRef<HTMLElement>>('main');
  private readonly menuButton = viewChild.required<ElementRef<HTMLButtonElement>>('menuButton');

  protected readonly me = this.session.me;
  protected readonly roles = ROLES;
  protected readonly menuOpen = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly links = computed(() => {
    const features = this.me()?.features;
    return [
      { path: '/', label: 'Command Centre', shown: true },
      { path: '/projects', label: 'Projects', shown: !!features?.add_codebase },
      { path: '/people', label: 'People', shown: !!features?.invite },
      { path: '/gallery', label: 'Design gallery', shown: true },
      { path: '/status', label: 'System status', shown: true },
    ].filter((link) => link.shown);
  });

  constructor() {
    // After moving to another screen, put keyboard and screen reader users at its start.
    this.router.events
      .pipe(
        filter((event) => event instanceof NavigationEnd),
        takeUntilDestroyed(),
      )
      .subscribe(() => {
        this.menuOpen.set(false);
        afterNextRender(() => this.focusMain(), { injector: this.injector });
      });
  }

  protected focusMain(event?: Event): void {
    event?.preventDefault();
    this.main().nativeElement.focus();
  }

  protected closeMenu(): void {
    if (this.menuOpen()) {
      this.menuOpen.set(false);
      this.menuButton().nativeElement.focus();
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
