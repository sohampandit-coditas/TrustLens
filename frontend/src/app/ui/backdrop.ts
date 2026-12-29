import {
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  inject,
  viewChild,
} from '@angular/core';

/** The bench table, out of focus, drawn once per window size. Nothing here moves. */
@Component({
  selector: 'app-backdrop',
  host: { 'aria-hidden': 'true', class: 'pointer-events-none fixed inset-0 -z-10 block' },
  template: '<canvas #canvas class="block h-full w-full"></canvas>',
})
export class Backdrop {
  private readonly canvas = viewChild.required<ElementRef<HTMLCanvasElement>>('canvas');

  constructor() {
    const destroy = inject(DestroyRef);
    afterNextRender(() => {
      const paint = () => paintTable(this.canvas().nativeElement);
      paint();
      window.addEventListener('resize', paint);
      destroy.onDestroy(() => window.removeEventListener('resize', paint));
    });
  }
}

function paintTable(canvas: HTMLCanvasElement): void {
  const context = canvas.getContext('2d');
  if (!context) {
    return;
  }
  // Half resolution: the image is meant to be soft.
  const width = (canvas.width = Math.ceil(window.innerWidth / 2));
  const height = (canvas.height = Math.ceil(window.innerHeight / 2));
  const fill = context.createLinearGradient(0, 0, 0, height);
  fill.addColorStop(0, '#111317');
  fill.addColorStop(0.45, '#262b33');
  fill.addColorStop(1, '#1b1f25');
  context.fillStyle = fill;
  context.fillRect(0, 0, width, height);

  // Light from the upper left.
  const glow = context.createRadialGradient(
    width * 0.2,
    height * 0.25,
    0,
    width * 0.2,
    height * 0.25,
    width * 0.7,
  );
  glow.addColorStop(0, 'rgb(150 170 200 / 20%)');
  glow.addColorStop(1, 'rgb(150 170 200 / 0%)');
  context.fillStyle = glow;
  context.fillRect(0, 0, width, height);

  // The breadboard's tapped holes, in perspective.
  context.filter = 'blur(1.5px)';
  context.fillStyle = 'rgb(5 6 8 / 75%)';
  const horizon = height * 0.04;
  for (let row = 1; row <= 22; row++) {
    const depth = row / 22;
    const y = horizon + (height - horizon) * depth * depth * 1.05;
    const gap = 14 + 62 * depth;
    for (let x = (width / 2) % gap; x < width; x += gap) {
      context.beginPath();
      context.ellipse(x, y, 1 + 5 * depth, 0.6 + 2.4 * depth, 0, 0, Math.PI * 2);
      context.fill();
    }
  }
}
