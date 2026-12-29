import { DestroyRef, Signal, inject, signal } from '@angular/core';

/** A media query as a signal. Call from an injection context. */
export function mediaQuery(query: string): Signal<boolean> {
  const media = window.matchMedia?.(query);
  const matches = signal(media?.matches ?? false);
  const update = () => matches.set(media.matches);
  media?.addEventListener?.('change', update);
  inject(DestroyRef).onDestroy(() => media?.removeEventListener?.('change', update));
  return matches.asReadonly();
}
