import { Routes } from '@angular/router';

import { canInvite, canAddCodebase, signedIn } from './core/auth/guards';
import { CommandCentre } from './features/command-centre/command-centre';
import { People } from './features/people/people';
import { Projects } from './features/projects/projects';
import { SignIn } from './features/sign-in/sign-in';
import { SystemStatus } from './features/system-status/system-status';
import { Shell } from './layout/shell';

export const routes: Routes = [
  { path: 'sign-in', component: SignIn, title: 'Sign in · TrustLens' },
  { path: 'status', component: SystemStatus, title: 'System status · TrustLens' },
  {
    path: '',
    component: Shell,
    canActivate: [signedIn],
    children: [
      { path: '', component: CommandCentre, title: 'Command Centre · TrustLens' },
      {
        path: 'projects',
        component: Projects,
        canActivate: [canAddCodebase],
        title: 'Projects · TrustLens',
      },
      { path: 'people', component: People, canActivate: [canInvite], title: 'People · TrustLens' },
      {
        path: 'gallery',
        loadComponent: () => import('./features/gallery/gallery').then((m) => m.Gallery),
        title: 'Design gallery · TrustLens',
      },
    ],
  },
  { path: '**', redirectTo: '' },
];
