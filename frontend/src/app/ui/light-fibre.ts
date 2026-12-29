import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  inject,
  input,
  signal,
} from '@angular/core';

interface Point {
  x: number;
  y: number;
}

/**
 * Light running from one element to another. It is decoration that repeats what the
 * page already says, so screen readers do not hear it.
 */
@Component({
  selector: 'app-light-fibre',
  host: { 'aria-hidden': 'true', class: 'pointer-events-none fixed inset-0 z-20 hidden lg:block' },
  template: `
    <svg class="h-full w-full overflow-visible" fill="none" stroke-linecap="round">
      @if (path(); as d) {
        <path [attr.d]="d" stroke="#4a8dff" stroke-width="8" opacity="0.18" />
        <path [attr.d]="d" stroke="#6aa5ff" stroke-width="2" opacity="0.9" />
        <path
          class="fibre-drift"
          [attr.d]="d"
          stroke="#dcebff"
          stroke-width="2"
          stroke-dasharray="46 260"
        />
      }
    </svg>
  `,
})
export class LightFibre {
  /** CSS selectors. The first match that is on screen is used. */
  readonly from = input.required<string>();
  readonly to = input.required<string>();

  protected readonly path = signal('');
  private lit: HTMLElement | null = null;

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroy = inject(DestroyRef);

    afterNextRender(() => {
      let frame = 0;
      const later = () => {
        frame ||= requestAnimationFrame(() => {
          frame = 0;
          this.draw();
        });
      };
      // The fibre's own changes must not schedule another draw.
      const mutations = new MutationObserver((records) => {
        if (records.some((record) => !host.contains(record.target))) {
          later();
        }
      });
      mutations.observe(document.body, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['class', 'style', 'aria-current', 'aria-pressed'],
      });
      const resizes = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(later);
      resizes?.observe(document.body);
      window.addEventListener('resize', later);
      window.addEventListener('scroll', later, { capture: true, passive: true });
      later();

      destroy.onDestroy(() => {
        cancelAnimationFrame(frame);
        mutations.disconnect();
        resizes?.disconnect();
        window.removeEventListener('resize', later);
        window.removeEventListener('scroll', later, { capture: true });
        this.light(null, { x: 0, y: 0 });
      });
    });
  }

  draw(): void {
    const from = visible(this.from());
    const to = visible(this.to());
    if (!from || !to) {
      this.path.set('');
      this.light(null, { x: 0, y: 0 });
      return;
    }
    const a = from.getBoundingClientRect();
    const b = to.getBoundingClientRect();
    const start = { x: a.right, y: a.top + a.height / 2 };
    // Enter the nearer side of the target, a little below its top edge.
    const fromLeft = b.left >= start.x;
    const plate = to.closest<HTMLElement>('.glass');
    // A target among text is marked `data-edge`: the light stops at its plate's rim.
    const stop = to.hasAttribute('data-edge') && plate ? plate.getBoundingClientRect() : b;
    const end = { x: fromLeft ? stop.left : stop.right, y: b.top + Math.min(28, b.height / 2) };
    const bend = Math.max(24, Math.abs(end.x - start.x) / 2);
    this.path.set(
      `M${start.x} ${start.y}C${start.x + bend} ${start.y} ${end.x + (fromLeft ? -bend : bend)} ${end.y} ${end.x} ${end.y}`,
    );
    this.light(plate, end);
  }

  /** The plate the light enters takes its colour at that point of the rim. */
  private light(plate: HTMLElement | null, at: Point): void {
    if (this.lit !== plate) {
      this.lit?.style.removeProperty('--lx');
      this.lit?.style.removeProperty('--ly');
      this.lit = plate;
    }
    if (plate) {
      const box = plate.getBoundingClientRect();
      plate.style.setProperty('--lx', `${at.x - box.left}px`);
      plate.style.setProperty('--ly', `${at.y - box.top}px`);
    }
  }
}

/** The first match that can actually be seen, so the fibre never trails off to nothing. */
function visible(selector: string): HTMLElement | null {
  const matches = [...document.querySelectorAll<HTMLElement>(selector)];
  return matches.find(onScreen) ?? null;
}

function onScreen(element: Element): boolean {
  if (element.getClientRects().length === 0) {
    return false;
  }
  const box = element.getBoundingClientRect();
  const y = box.top + box.height / 2;
  // A plate that scrolls can hide what is inside it.
  const plate = element.parentElement?.closest('[data-scroll], .glass')?.getBoundingClientRect();
  return y > 0 && y < window.innerHeight && (!plate?.height || (y > plate.top && y < plate.bottom));
}
