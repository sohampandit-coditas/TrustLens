import { Routes } from '@angular/router';

import { canInvite, signedIn } from './core/auth/guards';
import { Home } from './features/home/home';
import { People } from './features/people/people';
import { Report } from './features/report/report';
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
      { path: '', component: Home, title: 'Home · TrustLens' },
      { path: 'report/:id', component: Report, title: 'Report · TrustLens' },
      { path: 'people', component: People, canActivate: [canInvite], title: 'People · TrustLens' },
    ],
  },
  { path: '**', redirectTo: '' },
];
