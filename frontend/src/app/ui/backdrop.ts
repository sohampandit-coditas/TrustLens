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

  paintHoles(context, width, height);
  paintBench(context, width, height);
}

/** The breadboard's tapped holes, in perspective. */
function paintHoles(context: CanvasRenderingContext2D, width: number, height: number): void {
  // The breadboard's tapped holes, in perspective.
  context.filter = 'blur(1.5px)';
  context.fillStyle = 'rgb(5 6 8 / 45%)';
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

/**
 * A bench far out of focus: rails, lenses and one pale beam. It gives the glass plates
 * something to bend. Nothing on it is a finding, so the light has no evidence colour.
 */
function paintBench(context: CanvasRenderingContext2D, width: number, height: number): void {
  const along = (share: number): [number, number] => [
    width * (-0.05 + 1.1 * share),
    height * (0.86 - 0.62 * share),
  ];
  const line = (lift: number, thickness: number, color: string, blur: number) => {
    context.filter = `blur(${blur}px)`;
    context.strokeStyle = color;
    context.lineWidth = thickness;
    context.beginPath();
    const [x0, y0] = along(0);
    const [x1, y1] = along(1);
    context.moveTo(x0, y0 + lift);
    context.lineTo(x1, y1 + lift);
    context.stroke();
  };

  line(height * 0.11, height * 0.035, 'rgb(150 165 185 / 30%)', 7);
  line(0, height * 0.07, 'rgb(170 200 245 / 16%)', 18);
  line(0, height * 0.012, 'rgb(220 235 255 / 45%)', 5);

  context.filter = 'blur(4px)';
  context.lineWidth = height * 0.012;
  for (const share of [0.16, 0.38, 0.6, 0.82]) {
    const [x, y] = along(share);
    const radius = height * (0.12 - share * 0.05);
    context.strokeStyle = 'rgb(215 228 245 / 38%)';
    context.beginPath();
    context.ellipse(x, y, radius * 0.45, radius, -0.3, 0, Math.PI * 2);
    context.stroke();
  }
  context.filter = 'none';
}
