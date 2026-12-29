import { HttpErrorResponse } from '@angular/common/http';

/** The sentence to show for a failed request, from the API's problem details. */
export function problemText(error: unknown): string {
  if (error instanceof HttpErrorResponse && typeof error.error?.detail === 'string') {
    return error.error.detail;
  }
  return 'The request failed. Check that TrustLens is running, then try again.';
}
