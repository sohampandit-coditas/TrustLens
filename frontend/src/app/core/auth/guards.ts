import { inject } from '@angular/core';
import { CanActivateFn, Router, UrlTree } from '@angular/router';

import { Me } from '../api/models/me';
import { SessionStore } from './session';

/**
 * Keeps people off screens they cannot use. The API enforces the same rules;
 * these only decide what to draw.
 */
function allow(rule: (me: Me) => boolean): CanActivateFn {
  return async (): Promise<boolean | UrlTree> => {
    const session = inject(SessionStore);
    const router = inject(Router);
    await session.load();
    const me = session.me();
    if (!me) {
      return router.createUrlTree(['/sign-in']);
    }
    return rule(me) || router.createUrlTree(['/']);
  };
}

export const signedIn = allow(() => true);
export const canAddCodebase = allow((me) => me.features.add_codebase);
export const canInvite = allow((me) => me.features.invite);
