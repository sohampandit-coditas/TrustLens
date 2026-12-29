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
import { STATUS } from '../ui/finding-status';
import { Backdrop } from '../ui/backdrop';
import { LightFibre } from '../ui/light-fibre';
import { MiniBeam } from '../ui/mini-beam';
import { StillLight } from '../ui/still-light';
import { VoiceDock } from '../ui/voice-dock';
import { FindingMenu } from './finding-menu';

const ROLES = { owner: 'Owner', member: 'Member', viewer: 'Not invited yet' } as const;

@Component({
  selector: 'app-shell',
  imports: [
    Backdrop,
    LightFibre,
    MiniBeam,
    RouterLink,
    RouterLinkActive,
    RouterOutlet,
    StillLight,
    VoiceDock,
  ],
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
  protected readonly statuses = STATUS;
  protected readonly findings = inject(FindingMenu).list;
  protected readonly menuOpen = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly links = computed(() => {
    const features = this.me()?.features;
    return [
      { path: '/', label: 'Command Centre', icon: 'M2 14a7 7 0 1 1 14 0M9 14l3-5', shown: true },
      {
        path: '/projects',
        label: 'Projects',
        icon: 'M2 5h5l2 2h7v8H2z',
        shown: !!features?.add_codebase,
      },
      {
        path: '/people',
        label: 'People',
        icon: 'M9 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6M3 16c0-3 3-5 6-5s6 2 6 5',
        shown: !!features?.invite,
      },
      {
        path: '/gallery',
        label: 'Design gallery',
        icon: 'M3 3h5v5H3zM10 3h5v5h-5zM3 10h5v5H3zM10 10h5v5h-5z',
        shown: true,
      },
      { path: '/status', label: 'System status', icon: 'M2 10h3l2-5 4 9 2-4h3', shown: true },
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
