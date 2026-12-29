import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { catchError, throwError } from 'rxjs';

import { SessionStore } from './session';

/** A 401 on a signed-in screen means the session ended: go back to sign-in. */
export const expiredSession: HttpInterceptorFn = (request, next) => {
  const session = inject(SessionStore);
  const router = inject(Router);
  return next(request).pipe(
    catchError((error: unknown) => {
      if (error instanceof HttpErrorResponse && error.status === 401 && session.me()) {
        session.me.set(null);
        void router.navigate(['/sign-in'], { queryParams: { error: 'expired' } });
      }
      return throwError(() => error);
    }),
  );
};
