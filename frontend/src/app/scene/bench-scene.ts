/** The optical bench: a lamp, a rail, one round lens for each stage and one beam of light. */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

import { Light, beam, spill } from './light';
import { Parts, canvasTexture, materials, studio } from './parts';
import { BenchView, HOME_VIEW } from './view';

const LENSES = [-4.3, -0.4, 3.5];
const HEIGHT = 1.95;
const SOURCE = -7.4;
const END = 9.5;
/** Below this the result panel sits under the bench and the camera follows the current lens. */
export const NARROW = 1100;

export interface Point {
  x: number;
  y: number;
}

const ease = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const OFF = new THREE.Color('#59636f');
const ON = new THREE.Color('#a9ccff').multiplyScalar(1.25);

/** True without a usable graphics card, as on many remote desktops. Drawing is then slow. */
function drawnByProcessor(renderer: THREE.WebGLRenderer): boolean {
  const context = renderer.getContext();
  const info = context.getExtension('WEBGL_debug_renderer_info');
  const name = info ? String(context.getParameter(info.UNMASKED_RENDERER_WEBGL)) : '';
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
}

export class BenchScene {
  /** The glass panel the light ends at. */
  panel: HTMLElement | null = null;

  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(26, 1, 0.1, 90);
  private readonly composer: EffectComposer;
  private readonly rings: THREE.MeshBasicMaterial[] = [];
  private readonly light: Light = {
    time: { value: 0 },
    head: { value: SOURCE },
    pulse: { value: 0 },
    arrived: { value: 0 },
    strength: { value: 0 },
  };

  private view: BenchView = HOME_VIEW;
  private position = SOURCE;
  private from = SOURCE;
  /** 0 to 1 along the current move. */
  private progress = 1;
  private frame = 0;
  private last = 0;
  private frames = 0;
  private since = 0;
  private quality = 1;
  /** False until the graphics code is compiled, which happens without holding up the page. */
  private ready = false;
  private gone = false;
  /** No graphics card: draw less, and leave the page time to answer between frames. */
  private readonly weak: boolean;
  private rest = 0;

  constructor(
    host: HTMLElement,
    private readonly labelled: (points: Point[]) => void,
  ) {
    this.renderer = new THREE.WebGLRenderer({
      antialias: false,
      powerPreference: 'high-performance',
    });
    this.weak = drawnByProcessor(this.renderer);
    this.quality = this.weak ? 0.5 : 1;
    this.renderer.shadowMap.enabled = true;
    // Nothing that casts a shadow moves, so the shadows are drawn once.
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.transmissionResolutionScale = 0.6;
    this.renderer.domElement.setAttribute('aria-hidden', 'true');
    host.append(this.renderer.domElement);
    this.build(this.weak ? 512 : 2048);

    const target = new THREE.WebGLRenderTarget(4, 4, {
      type: THREE.HalfFloatType,
      samples: this.weak ? 0 : 2,
    });
    this.composer = new EffectComposer(this.renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    const bloom = new UnrealBloomPass(new THREE.Vector2(4, 4), 0.36, 0.55, 0.82);
    const resize = bloom.setSize.bind(bloom);
    // A soft glow needs no more than half the pixels.
    bloom.setSize = (width: number, height: number) => resize(width * 0.45, height * 0.45);
    this.composer.addPass(bloom);
    this.composer.addPass(new OutputPass());
    this.resize();
    void this.prepare();
  }

  /** Compiles for the target the scene is drawn into, or it would be compiled twice. */
  private async prepare(): Promise<void> {
    this.renderer.setRenderTarget(this.composer.renderTarget1);
    const compiled = this.renderer.compileAsync(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    await compiled;
    this.ready = true;
    this.request();
  }

  /** A change of stage moves the light. The first view after opening is shown as it stands. */
  show(asked: BenchView, settled: boolean): void {
    // The entrance is only for show, so a slow computer gets it finished.
    const view = this.weak && asked.entrance ? { ...asked, moving: false } : asked;
    const moved =
      view.done !== this.view.done ||
      view.mode !== this.view.mode ||
      (view.outcome === 'ready') !== (this.view.outcome === 'ready');
    this.view = view;
    if (moved) {
      this.from = this.position;
      this.progress = settled || !view.moving ? 1 : 0;
    }
    if (!view.moving) {
      this.progress = 1;
    }
    this.request();
  }

  resize(): void {
    const width = window.innerWidth;
    const height = window.innerHeight;
    const ratio = Math.min(window.devicePixelRatio, 1.75) * this.quality;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(width, height);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.request();
  }

  dispose(): void {
    this.gone = true;
    clearTimeout(this.rest);
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.composer.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }

  /** Draw calls in the last frame, for measuring. */
  get calls(): number {
    return this.renderer.info.render.calls;
  }

  private request(): void {
    if (!this.ready || this.gone || this.frame || this.rest) {
      return;
    }
    if (this.weak && this.last) {
      this.rest = window.setTimeout(() => {
        this.rest = 0;
        this.frame = requestAnimationFrame(this.tick);
      }, 150);
    } else {
      this.frame = requestAnimationFrame(this.tick);
    }
  }

  /** True while something is moving: a lens being worked on, or light on its way. */
  private get busy(): boolean {
    const { mode, outcome, moving, entrance } = this.view;
    return moving && mode === 'live' && (outcome === 'running' || this.progress < 1 || !!entrance);
  }

  private readonly tick = (now: number): void => {
    this.frame = 0;
    const step = this.last ? Math.min((now - this.last) / 1000, this.weak ? 0.4 : 0.05) : 0;
    this.last = now;
    if (this.busy) {
      this.light.time.value += step;
      this.progress = Math.min(1, this.progress + step / (this.view.entrance ? 2.8 : 1.4));
    }
    this.draw();
    if (this.busy) {
      this.adapt(now);
      this.request();
    } else {
      this.last = this.since = this.frames = 0;
    }
  };

  /** Gives up sharpness before smoothness, and never more than 30% of it. */
  private adapt(now: number): void {
    if (!this.since) {
      this.since = now;
      this.frames = 0;
      return;
    }
    this.frames++;
    if (now - this.since > 1500) {
      const rate = (this.frames * 1000) / (now - this.since);
      this.since = 0;
      if (rate < 50 && this.quality > 0.72) {
        this.quality *= 0.88;
        this.resize();
      }
    }
  }

  private draw(): void {
    const { mode, done, outcome, moving, entrance } = this.view;
    const width = window.innerWidth;
    const height = window.innerHeight;
    const narrow = width < NARROW;
    const home = mode === 'home';
    const halted = outcome === 'stopped' || outcome === 'failed';

    const wanted = home
      ? SOURCE
      : outcome === 'ready'
        ? this.end(narrow)
        : LENSES[Math.min(done, LENSES.length - 1)];
    const k = ease(this.progress);
    this.position = this.from + (wanted - this.from) * k;

    this.light.head.value = this.position;
    this.light.pulse.value = !home && outcome === 'running' && moving ? 1 : 0;
    this.light.strength.value = home ? 0 : halted ? 0.35 : 1;
    this.light.arrived.value = !home && outcome === 'ready' ? k : 0;

    // A ring lights only for a finished stage. The one being worked on breathes, dimly.
    this.rings.forEach((ring, index) => {
      ring.color.copy(OFF);
      if (!home && index < done && (!entrance || this.position >= LENSES[index])) {
        ring.color.lerp(ON, halted ? 0.4 : 1);
      } else if (!home && index === done && outcome === 'running') {
        ring.color.lerp(ON, moving ? 0.3 + 0.14 * Math.sin(this.light.time.value * 2.4) : 0.34);
      }
    });

    this.aim(narrow, width, height);
    this.labelled(LENSES.map((x) => this.project(x, 0, 1)));
    this.light.head.value = this.position;
    this.composer.render();
    this.throwOnPanel(narrow);
  }

  private aim(narrow: boolean, width: number, height: number): void {
    const short = Math.max(0, Math.min(1, (860 - height) / 200));
    // In a short window the words need the room above the bench.
    const lift = this.view.mode === 'home' ? 1.7 : this.view.entrance ? 0.8 : 0;
    const low = lift * Math.max(0, Math.min(1, (800 - height) / 210));
    const distance = narrow ? 21 : Math.max(21.4 + short * 2.5, 47 / this.camera.aspect);
    const follow = Math.min(Math.max(this.position, -4.3), 3.5) + 0.2;
    const look = new THREE.Vector3(
      narrow ? follow : 1.1,
      // On a phone's Home the bench sits low, clear of the field.
      narrow
        ? this.view.mode === 'home'
          ? 4.4
          : this.view.entrance
            ? 1.45
            : height > width
              ? 0.9
              : 1.4
        : 1.8 + short * 0.75 + low,
      0,
    );
    this.camera.position
      .copy(look)
      .addScaledVector(new THREE.Vector3(-0.42, 0.34, 1).normalize(), distance);
    this.camera.lookAt(look);
    this.camera.updateMatrixWorld();
  }

  private project(x: number, y: number, z: number): Point {
    const at = new THREE.Vector3(x, y, z).project(this.camera);
    return { x: ((at.x + 1) / 2) * window.innerWidth, y: ((1 - at.y) / 2) * window.innerHeight };
  }

  /** Where along the rail the beam meets the panel's left edge. */
  private end(narrow: boolean): number {
    const box = this.panel?.getBoundingClientRect();
    if (narrow || !box?.width) {
      return narrow ? END + 8 : END;
    }
    let low = LENSES[LENSES.length - 1];
    let high = 16;
    for (let step = 0; step < 18; step++) {
      const middle = (low + high) / 2;
      if (this.project(middle, HEIGHT, 0).x < box.left + 1) {
        low = middle;
      } else {
        high = middle;
      }
    }
    return low;
  }

  /** The panel's rim takes the light where it enters. */
  private throwOnPanel(narrow: boolean): void {
    const panel = this.panel;
    if (!panel) {
      return;
    }
    if (narrow || this.light.arrived.value < 0.9) {
      panel.style.removeProperty('--lx');
      panel.style.removeProperty('--ly');
      return;
    }
    const box = panel.getBoundingClientRect();
    const a = this.project(LENSES[2], HEIGHT, 0);
    const b = this.project(16, HEIGHT, 0);
    const y = a.y + ((box.left - a.x) * (b.y - a.y)) / (b.x - a.x);
    panel.style.setProperty('--lx', '0px');
    panel.style.setProperty('--ly', `${y - box.top}px`);
  }

  private build(shadows: number): void {
    const scene = this.scene;
    scene.background = new THREE.Color('#171a1f');
    scene.fog = new THREE.Fog('#171a1f', 26, 50);
    scene.environment = studio(this.renderer);
    scene.environmentIntensity = 1.1;

    const key = new THREE.DirectionalLight('#fff3e4', 2.2);
    key.position.set(-7, 12, 6);
    key.castShadow = true;
    key.shadow.mapSize.set(shadows, shadows);
    Object.assign(key.shadow.camera, { left: -12, right: 12, top: 9, bottom: -9 });
    key.shadow.radius = 6;
    key.shadow.normalBias = 0.03;
    scene.add(key);

    const surfaces = materials();
    const parts = new Parts();
    const turned: [number, number, number] = [0, 0, Math.PI / 2];

    parts.add(new THREE.BoxGeometry(32, 0.14, 0.8), surfaces.rail, [7, 0.07, 0]);
    parts.add(new THREE.BoxGeometry(32, 0.12, 0.4), surfaces.railTop, [7, 0.2, 0]);

    // The lamp.
    const lamp = -7.5;
    parts.add(new THREE.BoxGeometry(1, 0.6, 0.6), surfaces.black, [lamp - 0.5, HEIGHT, 0]);
    for (let fin = 0; fin < 6; fin++) {
      const at: [number, number, number] = [lamp - 0.9 + fin * 0.11, HEIGHT, 0];
      parts.add(new THREE.BoxGeometry(0.03, 0.68, 0.68), surfaces.dark, at);
    }
    const nozzle = new THREE.CylinderGeometry(0.18, 0.18, 0.16, 48);
    parts.add(nozzle, surfaces.steel, [lamp + 0.05, HEIGHT, 0], turned);
    const post = new THREE.CylinderGeometry(0.09, 0.09, HEIGHT - 0.5, 32);
    parts.add(post, surfaces.steel, [lamp - 0.5, (HEIGHT - 0.5) / 2 + 0.2, 0]);
    parts.add(new THREE.BoxGeometry(0.8, 0.2, 0.9), surfaces.dark, [lamp - 0.5, 0.34, 0]);
    const glow = new THREE.Mesh(
      new THREE.CylinderGeometry(0.08, 0.08, 0.17, 32),
      new THREE.MeshBasicMaterial({ color: '#d9e8ff' }),
    );
    glow.position.set(lamp + 0.055, HEIGHT, 0);
    glow.rotation.z = Math.PI / 2;
    scene.add(glow);

    this.lenses(parts, surfaces);
    scene.add(...parts.build());
    this.beams();
    this.table();
  }

  private lenses(parts: Parts, surfaces: ReturnType<typeof materials>): void {
    const profile: THREE.Vector2[] = [];
    for (let step = 0; step <= 28; step++) {
      const a = step / 28;
      profile.push(new THREE.Vector2(a * 0.98, 0.24 * (1 - a * a) + 0.03));
    }
    for (let step = 28; step >= 0; step--) {
      const a = step / 28;
      profile.push(new THREE.Vector2(a * 0.98, -0.24 * (1 - a * a) - 0.03));
    }
    const glass = new THREE.LatheGeometry(profile, 96);
    const frame = [
      [0.98, -0.17],
      [1.03, -0.22],
      [1.12, -0.22],
      [1.17, -0.17],
      [1.17, 0.17],
      [1.12, 0.22],
      [1.03, 0.22],
      [0.98, 0.17],
      [0.98, -0.17],
    ].map(([x, y]) => new THREE.Vector2(x, y));
    const lensMaterial = new THREE.MeshPhysicalMaterial({
      color: '#e6f0ff',
      transmission: 1,
      thickness: 0.6,
      ior: 1.52,
      roughness: 0,
      dispersion: 3,
      iridescence: 0.7,
      iridescenceIOR: 1.8,
      clearcoat: 1,
      envMapIntensity: 1.5,
    });

    for (const x of LENSES) {
      parts.add(new THREE.BoxGeometry(0.95, 0.26, 1.1), surfaces.dark, [x, 0.38, 0]);
      const knob = new THREE.CylinderGeometry(0.12, 0.12, 0.16, 32);
      parts.add(knob, surfaces.steel, [x, 0.38, 0.62], [Math.PI / 2, 0, 0]);
      parts.add(new THREE.CylinderGeometry(0.15, 0.18, 0.3, 40), surfaces.black, [x, 0.64, 0]);

      const holder = new THREE.Matrix4()
        .makeRotationZ(Math.PI / 2)
        .setPosition(new THREE.Vector3(x, HEIGHT, 0));
      parts.add(new THREE.LatheGeometry(frame, 128), surfaces.black, [0, 0, 0], [0, 0, 0], holder);
      for (const y of [-0.08, 0, 0.08]) {
        const groove = new THREE.TorusGeometry(1.174, 0.016, 10, 128);
        parts.add(groove, surfaces.dark, [0, y, 0], [Math.PI / 2, 0, 0], holder);
      }

      const lit = new THREE.MeshBasicMaterial({ color: OFF });
      this.rings.push(lit);
      for (const y of [-0.222, 0.222]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(1.03, 0.02, 12, 128), lit);
        ring.position.set(x - y, HEIGHT, 0);
        ring.rotation.y = Math.PI / 2;
        this.scene.add(ring);
      }
      const lens = new THREE.Mesh(glass, lensMaterial);
      lens.position.set(x, HEIGHT, 0);
      lens.rotation.z = Math.PI / 2;
      this.scene.add(lens);
    }
  }

  private beams(): void {
    const base = { height: HEIGHT, color: '#4a8dff' };
    this.scene.add(
      beam(this.light, {
        ...base,
        from: SOURCE,
        to: 23.6,
        radii: [0.62, 1.5],
        strength: 0.42,
        falloff: 2.2,
        smoke: 0.9,
        pulse: 0.25,
        ahead: true,
      }),
    );
    // Every lens focuses the light a little more.
    const edges = [SOURCE, ...LENSES, 23.6];
    const radii: [number, number][] = [
      [0.1, 0.72],
      [0.66, 0.4],
      [0.38, 0.18],
      [0.11, 0.07],
    ];
    radii.forEach(([start, end], index) => {
      const part = { ...base, from: edges[index], to: edges[index + 1], ahead: false };
      this.scene.add(
        beam(this.light, {
          ...part,
          radii: [start, end],
          strength: 0.42 + index * 0.12,
          falloff: 2.2 - index * 0.32,
          smoke: 0.85 - index * 0.22,
          pulse: 0.5,
        }),
        beam(this.light, {
          ...part,
          radii: [start * 0.32 + 0.02, end * 0.32 + 0.02],
          color: '#a9ccff',
          strength: 0.7 + index * 0.24,
          falloff: 1,
          smoke: 0.3,
          pulse: 1,
        }),
      );
    });
  }

  private table(): void {
    const holes = canvasTexture(128, (context) => {
      context.fillStyle = '#fff';
      context.fillRect(0, 0, 128, 128);
      for (const [colour, y, radius] of [
        ['#8d959e', 66, 10],
        ['#07090b', 64, 8.5],
      ] as const) {
        context.fillStyle = colour;
        context.beginPath();
        context.arc(64, y, radius, 0, Math.PI * 2);
        context.fill();
      }
    });
    holes.wrapS = holes.wrapT = THREE.RepeatWrapping;
    holes.repeat.set(96, 72);
    const table = new THREE.Mesh(
      new THREE.PlaneGeometry(120, 90),
      new THREE.MeshPhysicalMaterial({
        color: '#2f353e',
        metalness: 0.45,
        roughness: 0.42,
        map: holes,
        envMapIntensity: 0.32,
      }),
    );
    table.position.z = -6;
    table.rotation.x = -Math.PI / 2;
    table.receiveShadow = true;
    this.scene.add(table, spill(this.light));
  }
}
