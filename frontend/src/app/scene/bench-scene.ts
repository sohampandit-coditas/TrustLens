/**
 * Draws the light behind a screen. While it may move, a new set of rays is traced for every
 * picture, through glass that drifts a little, so the light really bends as it moves.
 */
import { Program, Target, drawnByProcessor, target } from './gl';
import { Box, EVERYWHERE, FALLS, Plan, Point, ballPlan, lensPlan } from './layout';
import { STRIDE, roomFor, trace } from './optics';
import { FADE, GLOW, LINES, SHOW, SHRINK } from './shaders';
import { BenchView } from './view';

/** Moving light repeats this many sets of rays, each weighing a little less than the last. */
const SETS = 24;
const FADING = 0.93;
const STAGE_MS = 1400;
const ENTRY_MS = 1100;

interface Pace {
  rays: number;
  /** Sets traced at once when the glass changes, before the first picture. */
  first: number;
  /** Sets that a still picture is made of. */
  still: number;
  every: number;
  density: number;
}

const FAST: Pace = { rays: 2600, first: SETS, still: 240, every: 30, density: 2 };
/** Without a graphics card: a smaller picture, drawn a few times a second. */
const SLOW: Pace = { rays: 1500, first: 12, still: 12, every: 300, density: 0.5 };

export interface Show {
  view: BenchView;
  moving: boolean;
  from: HTMLElement | null;
  to: HTMLElement | null;
}

export class BenchScene {
  private readonly canvas = document.createElement('canvas');
  private readonly gl: WebGL2RenderingContext;
  private readonly pace: Pace;
  private readonly precise: boolean;
  private readonly lines: Program;
  private readonly fade: Program;
  private readonly shrink: Program;
  private readonly glow: Program;
  private readonly picture: Program;
  private readonly paths: WebGLVertexArrayObject;
  private readonly nothing: WebGLVertexArrayObject;
  private readonly buffer: WebGLBuffer;
  private readonly numbers: Float32Array;
  private readonly watcher: ResizeObserver;

  private light: Target | null = null;
  private small: Target | null = null;
  private haze: Target | null = null;
  private width = 0;
  private density = 1;

  private now: Show | null = null;
  private plan: Plan | null = null;
  private measured = '';
  private weight = 0;
  private seed = 0;
  private time = 0;
  private last = 0;
  private slow = 0;
  private front = 0;
  private from = 0;
  private began = 0;
  private takes = 0;
  private pointer: Point = { x: 0, y: 0 };
  private look: Point = { x: 0, y: 0 };
  private frame = 0;

  /** Throws without WebGL 2 or numbers fine enough to add light up in. */
  constructor(
    private readonly host: HTMLElement,
    private readonly place: (points: Point[], upright: boolean) => void,
  ) {
    const gl = this.canvas.getContext('webgl2', { alpha: false, antialias: false });
    if (!gl) {
      throw new Error('No WebGL 2.');
    }
    const float = gl.getExtension('EXT_color_buffer_float');
    if (!float && !gl.getExtension('EXT_color_buffer_half_float')) {
      throw new Error('No float pictures.');
    }
    this.gl = gl;
    this.precise = !!float && !!gl.getExtension('EXT_float_blend');
    this.pace = drawnByProcessor(gl) ? SLOW : FAST;
    this.density = this.pace.density;
    this.lines = new Program(gl, LINES);
    this.fade = new Program(gl, FADE);
    this.shrink = new Program(gl, SHRINK);
    this.glow = new Program(gl, GLOW);
    this.picture = new Program(gl, SHOW);
    this.numbers = new Float32Array(roomFor(this.pace.rays));
    this.nothing = gl.createVertexArray();
    this.paths = gl.createVertexArray();
    this.buffer = gl.createBuffer();
    gl.bindVertexArray(this.paths);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.numbers.byteLength, gl.STREAM_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, STRIDE * 4, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, STRIDE * 4, 8);
    host.append(this.canvas);

    this.watcher = new ResizeObserver(() => this.settle());
    window.addEventListener('resize', this.settle);
    window.addEventListener('pointermove', this.point, { passive: true });
    void document.fonts?.ready.then(this.settle);
  }

  show(next: Show): void {
    const before = this.now;
    this.now = next;
    this.watcher.disconnect();
    for (const element of [this.host.parentElement, next.from, next.to]) {
      if (element) {
        this.watcher.observe(element);
      }
    }
    const old = this.front;
    const changed = before?.view.mode !== next.view.mode;
    this.settle();
    if (!this.plan) {
      return;
    }
    if (!next.moving) {
      this.front = this.plan.front;
      this.takes = 0;
    } else if (next.view.mode === 'ball' ? changed : before && this.plan.front > old) {
      // The light sets out: across the ball, or from the last lens to the next.
      this.from = changed ? 0 : old;
      this.began = performance.now();
      this.takes = next.view.mode === 'ball' ? ENTRY_MS : STAGE_MS;
    } else if (!this.takes) {
      this.front = this.plan.front;
    }
    this.wake();
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.watcher.disconnect();
    window.removeEventListener('resize', this.settle);
    window.removeEventListener('pointermove', this.point);
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.canvas.remove();
  }

  private readonly point = (event: PointerEvent) => {
    if (event.pointerType === 'mouse') {
      this.pointer = {
        x: event.clientX / window.innerWidth - 0.5,
        y: event.clientY / window.innerHeight - 0.5,
      };
    }
  };

  /** Measures the page again and, if anything has moved, sets the glass up anew. */
  private readonly settle = () => {
    if (!this.now) {
      return;
    }
    const { view, from, to } = this.now;
    const origin = this.host.getBoundingClientRect();
    const box = (element: HTMLElement | null): Box | null => {
      const rect = element?.getBoundingClientRect();
      return rect
        ? {
            left: rect.left - origin.left,
            top: rect.top - origin.top,
            width: rect.width,
            height: rect.height,
          }
        : null;
    };
    const size = {
      width: this.host.clientWidth,
      height: window.innerHeight,
      across: !window.matchMedia(FALLS).matches,
    };
    const boxes = [box(from), box(to)] as const;
    const shape = { ...view, held: undefined };
    const measured = JSON.stringify([size, boxes, shape, window.devicePixelRatio]);
    if (measured === this.measured) {
      return;
    }
    this.measured = measured;
    this.plan =
      view.mode === 'ball'
        ? ballPlan(size, ...boxes, !!view.mirrored)
        : lensPlan(size, ...boxes, view);
    this.canvas.hidden = !this.plan;
    this.place(this.plan?.labels ?? [], !!this.plan?.upright);
    if (this.plan) {
      this.resize(size.width, this.plan.height);
      if (!this.takes) {
        this.front = this.plan.front;
      }
      this.weight = 0;
    }
    this.wake();
  };

  private resize(width: number, height: number): void {
    const { gl, canvas } = this;
    const density = Math.min(window.devicePixelRatio, this.density);
    const wide = Math.max(1, Math.round(width * density));
    const tall = Math.max(1, Math.round(height * density));
    this.width = width;
    canvas.style.width = `${width}px`;
    canvas.style.height = `${height}px`;
    if (this.light && canvas.width === wide && canvas.height === tall) {
      return;
    }
    canvas.width = wide;
    canvas.height = tall;
    for (const old of [this.light, this.small, this.haze]) {
      if (old) {
        gl.deleteTexture(old.texture);
        gl.deleteFramebuffer(old.frame);
      }
    }
    const [w, h] = [Math.max(1, wide >> 2), Math.max(1, tall >> 2)];
    const levels = Math.floor(Math.log2(Math.max(w, h))) + 1;
    this.light = target(gl, wide, tall, this.precise ? gl.RGBA32F : gl.RGBA16F, false);
    this.small = target(gl, w, h, gl.RGBA16F, true, levels);
    this.haze = target(gl, w, h, gl.RGBA16F, true);
  }

  private wake(): void {
    cancelAnimationFrame(this.frame);
    this.frame = requestAnimationFrame(this.step);
  }

  private readonly step = (now: number) => {
    const { plan, now: show, pace } = this;
    if (!plan || !show) {
      return;
    }
    const since = now - this.last;
    if (since < pace.every - 4) {
      this.frame = requestAnimationFrame(this.step);
      return;
    }
    this.last = now;
    if (show.view.held && this.weight) {
      // The connection is lost: the last picture stays exactly as it was.
      return;
    }
    const alive = show.moving && !['stopped', 'failed'].includes(show.view.outcome);

    if (alive) {
      this.keepUp(since);
      this.time += Math.min(since, 100) / 1000;
      this.look.x += (this.pointer.x - this.look.x) * 0.05;
      this.look.y += (this.pointer.y - this.look.y) * 0.05;
      const sets = this.weight ? 1 : pace.first;
      for (let i = 0; i < sets; i++) {
        this.add(plan, FADING);
      }
      if (this.takes) {
        const share = Math.min((now - this.began) / this.takes, 1);
        const goal = Math.min(plan.front, this.from + 1900);
        this.front = this.from + (goal - this.from) * (1 - (1 - share) ** 3);
        if (share === 1) {
          this.takes = 0;
          this.front = plan.front;
        }
      }
    } else {
      const sets = Math.min(pace.first, pace.still - this.weight);
      for (let i = 0; i < sets; i++) {
        this.add(plan, 1);
      }
    }
    this.paint(plan, alive);
    if (alive || this.weight < pace.still) {
      this.frame = requestAnimationFrame(this.step);
    }
  };

  /** On a computer that cannot draw this fast, a smaller picture keeps the movement smooth. */
  private keepUp(since: number): void {
    this.slow = since > 48 && since < 400 ? this.slow + 1 : 0;
    if (this.slow > 20 && this.pace === FAST && this.density > 0.75) {
      this.slow = 0;
      this.density = Math.min(window.devicePixelRatio, this.density) * 0.8;
      this.resize(this.width, this.plan!.height);
      this.weight = 0;
    }
  }

  /** Traces one set of rays and adds its light to what is there, which first fades a little. */
  private add(plan: Plan, keep: number): void {
    const { gl, light, pace } = this;
    if (this.weight === 0) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, light!.frame);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
    const optics = plan.optics;
    const ball = optics.arcs.length === 1 ? optics.arcs[0] : null;
    const rest = ball && { x: ball.x, y: ball.y };
    if (ball && keep < 1) {
      ball.x += this.drift(plan).x;
      ball.y += this.drift(plan).y;
    }
    // Still light never repeats a set; moving light goes round the same few.
    this.seed = keep < 1 ? (this.seed + 1) % SETS : this.seed + 1;
    const used = trace(optics, plan.frame, pace.rays, this.seed, this.numbers);
    if (ball && rest) {
      Object.assign(ball, rest);
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, light!.frame);
    gl.viewport(0, 0, light!.width, light!.height);
    gl.enable(gl.BLEND);
    if (keep < 1 && this.weight) {
      gl.blendColor(keep, keep, keep, keep);
      gl.blendFunc(gl.ZERO, gl.CONSTANT_COLOR);
      this.fade.use();
      gl.bindVertexArray(this.nothing);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.blendFunc(gl.ONE, gl.ONE);
    this.lines.use().set({ res: [this.width, plan.height] });
    gl.bindVertexArray(this.paths);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.numbers, 0, used);
    gl.drawArrays(gl.LINES, 0, used / STRIDE);
    gl.disable(gl.BLEND);
    this.weight = this.weight * keep + 1;
  }

  /** The ball floats: a few pixels, in the light's own directions. */
  private drift(plan: Plan): Point {
    const size = (plan.ball?.r ?? 0) / 168;
    return {
      x: size * (3 * Math.sin(this.time * 0.53) + 8 * this.look.x),
      y: size * (3.5 * Math.sin(this.time * 0.71) + 4 * this.look.y),
    };
  }

  private paint(plan: Plan, alive: boolean): void {
    const { gl, light, small, haze, canvas } = this;
    // A line is as wide as one real pixel, so its light is spread over fewer CSS pixels.
    const strength = canvas.width / this.width / Math.max(this.weight, 1);
    const over = (source: Target, into: Target | null) => {
      gl.bindTexture(gl.TEXTURE_2D, source.texture);
      gl.bindFramebuffer(gl.FRAMEBUFFER, into?.frame ?? null);
      gl.viewport(0, 0, into?.width ?? canvas.width, into?.height ?? canvas.height);
    };
    gl.bindVertexArray(this.nothing);
    gl.activeTexture(gl.TEXTURE0);
    over(light!, small);
    this.shrink.use().set({ k: strength });
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    over(small!, haze);
    gl.generateMipmap(gl.TEXTURE_2D);
    this.glow.use();
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, haze!.texture);
    gl.activeTexture(gl.TEXTURE0);
    over(light!, null);
    const { frame, ball, lenses } = plan;
    const drift = ball && alive ? this.drift(plan) : { x: 0, y: 0 };
    const dim = ['stopped', 'failed'].includes(this.now!.view.outcome) ? 0.4 : 1;
    this.picture
      .use()
      .setInt('light', 0)
      .setInt('glow', 1)
      .setInt('lenses', lenses.length)
      .set({
        k: strength,
        time: this.time,
        floorY: plan.floor ?? -1,
        front: Math.min(this.front, EVERYWHERE),
        dim,
        // Down a phone the light starts in the picture, so it comes up softly.
        enter: lenses.length && plan.upright ? 80 : 1,
        flow: alive ? 1 : 0,
        density: canvas.width / this.width,
        half_: Math.max(plan.half, 1),
        res: [this.width, plan.height],
        origin: [frame.x0, frame.y0],
        along: [frame.ax, frame.ay],
        look: [
          0.32 * Math.sin(this.time * 0.23) + this.look.x * 0.7,
          0.16 * Math.sin(this.time * 0.31) + this.look.y * 0.5,
        ],
        ball: ball
          ? [
              ball.x + frame.ax * drift.x + frame.bx * drift.y,
              ball.y + frame.ay * drift.x + frame.by * drift.y,
              ball.r,
            ]
          : [0, 0, 0],
      });
    lenses.forEach(({ x, y, r, off, lit }, i) =>
      this.picture.set({ [`lens[${i}]`]: [x, y, r, off], [`lit[${i}]`]: lit ? 1 : 0 }),
    );
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}
