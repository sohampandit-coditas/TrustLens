import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';

import { LIGHT_COLOR, Light, STATIONS, Segment, beamFor } from './beam';
import { ElementId } from './events';
import { Mount } from './mounts';
import { Flow, beam, dust, spill } from './scene-light';
import {
  BACK_ROW,
  BEAM_HEIGHT,
  Materials,
  Parts,
  canvasTexture,
  ends,
  lensGeometry,
  materials,
  mount,
  rail,
  scaleMaterial,
  studio,
} from './scene-parts';
import { ELEMENTS, Finding } from './state';

export interface SceneModel {
  mounts: Mount[];
  finding: Finding | null;
  challengedAt: ElementId | null;
  exchange: { from: string; to: string } | null;
  /** True while the investigation is playing. */
  running: boolean;
}

export interface Point {
  x: number;
  y: number;
}

/** Where the scene's parts are on screen, in CSS pixels from the canvas corner. */
export interface Anchors {
  /** For each mount: straight under or over its lens, and where its stem meets the metal. */
  mounts: Record<string, Point & { stem: number }>;
  /** Centre of the lamp, for the label under it. */
  lamp: Point;
  source: Point;
  sink: Point;
}

/** Room taken by the plates that float over the canvas. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface FrameReport {
  framesPerSecond: number;
  drawCalls: number;
  pixels: string;
  /** Share of full 3D resolution in use. */
  resolution: number;
  renderer: string;
}

const SOURCE_X = -6.35;
const SINK_X = 6.35;
const FOCUS_MS = 600;
const LOWEST_RESOLUTION = 0.7;
const MOUNT_LIGHT: Record<ElementId, string> = {
  scanner: LIGHT_COLOR.scanner,
  trace: LIGHT_COLOR.trace,
  ai: LIGHT_COLOR.ai,
  // White means reproduced only, so verification gets a neutral rim.
  verify: '#9fb0c4',
};

/** Position along the bench of a place on the beam, from 0 to 1. */
const xOf = (at: number) =>
  SOURCE_X +
  ((at - STATIONS[0]) / (STATIONS[STATIONS.length - 1] - STATIONS[0])) * (SINK_X - SOURCE_X);
const stationX = (station: ElementId) =>
  xOf(STATIONS[ELEMENTS.findIndex((element) => element.id === station) + 1]);

export class BenchScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(24, 2, 0.1, 90);
  private readonly composer: EffectComposer;
  private readonly surfaces: Materials = materials();
  private readonly lit = new Map<string, THREE.MeshBasicMaterial>();
  private readonly scaleSurface = scaleMaterial();
  private readonly flow: Flow = { time: { value: 2 }, pulse: { value: 0 }, focus: { value: 1 } };
  private readonly hardware = new THREE.Group();
  private readonly light = new THREE.Group();
  private model: SceneModel | null = null;
  private hardwareKey = '';
  private lightKey = '';
  private size = { width: 1, height: 1 };
  private insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private resolution = 1;
  private moving = false;
  private frame = 0;
  private last = 0;
  private focusStart = 0;
  private counted = { frames: 0, since: 0 };
  private measuring: { frames: number; since: number; done: () => void; until: number } | null =
    null;

  constructor(
    canvas: HTMLCanvasElement,
    private readonly onAnchors: (anchors: Anchors) => void,
  ) {
    const renderer = new THREE.WebGLRenderer({ canvas, powerPreference: 'high-performance' });
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.transmissionResolutionScale = 0.5;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.autoUpdate = false;
    renderer.info.autoReset = false;
    this.renderer = renderer;

    this.scene.background = new THREE.Color('#171a1f');
    this.scene.fog = new THREE.Fog('#171a1f', 30, 52);
    this.scene.environment = studio(renderer);
    this.scene.environmentIntensity = 1.15;
    this.scene.add(this.hardware, this.light, this.table(), this.keyLight());

    const target = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 2 });
    this.composer = new EffectComposer(renderer, target);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    // The glow is the largest cost, so it runs well under half resolution.
    const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.34, 0.55, 0.82);
    const full = bloom.setSize.bind(bloom);
    bloom.setSize = (width, height) => full(width * 0.45, height * 0.45);
    this.composer.addPass(bloom);
    this.composer.addPass(new OutputPass());
  }

  show(model: SceneModel): void {
    this.model = model;
    this.flow.pulse.value = model.running && this.moving ? 0.9 : 0;
    this.buildHardware(model);
    this.buildLight(model);
    this.requestFrame();
  }

  setMoving(moving: boolean): void {
    this.moving = moving;
    this.flow.pulse.value = this.model?.running && moving ? 0.9 : 0;
    if (!moving) {
      this.flow.focus.value = 1;
    }
    this.last = 0;
    this.counted = { frames: 0, since: 0 };
    this.requestFrame();
  }

  resize(width: number, height: number, insets: Insets): void {
    if (!width || !height) {
      return;
    }
    this.size = { width, height };
    this.insets = insets;
    this.applySize();
    this.fit();
    this.requestFrame();
  }

  /** Renders for a while and reports what this machine managed. */
  measure(seconds: number): Promise<FrameReport> {
    return new Promise((resolve) => {
      const now = performance.now();
      this.measuring = {
        frames: 0,
        since: now,
        until: now + seconds * 1000,
        done: () => {
          const { frames, since } = this.measuring!;
          const context = this.renderer.getContext();
          const debug = context.getExtension('WEBGL_debug_renderer_info');
          resolve({
            framesPerSecond: Math.round((frames / ((performance.now() - since) / 1000)) * 10) / 10,
            drawCalls: this.renderer.info.render.calls,
            pixels: `${context.drawingBufferWidth} by ${context.drawingBufferHeight}`,
            resolution: Math.round(this.resolution * 100),
            renderer: String(
              context.getParameter(debug?.UNMASKED_RENDERER_WEBGL ?? context.RENDERER),
            ),
          });
        },
      };
      this.requestFrame();
    });
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.clear(this.hardware);
    this.clear(this.light);
    this.composer.dispose();
    this.renderer.dispose();
  }

  private requestFrame(): void {
    this.frame ||= requestAnimationFrame((time) => this.draw(time));
  }

  private draw(time: number): void {
    this.frame = 0;
    const elapsed = this.last ? Math.min((time - this.last) / 1000, 0.05) : 0;
    this.last = time;
    if (this.moving) {
      this.flow.time.value += elapsed;
      this.flow.focus.value = Math.min(1, (performance.now() - this.focusStart) / FOCUS_MS);
      this.holdFrameRate(time);
    }
    this.renderer.info.reset();
    this.composer.render();

    if (this.measuring) {
      this.measuring.frames++;
      if (performance.now() >= this.measuring.until) {
        this.measuring.done();
        this.measuring = null;
      }
    }
    if (this.moving || this.measuring) {
      this.requestFrame();
    }
  }

  /** Drops the 3D resolution in steps when frames are slow. Text is HTML and stays sharp. */
  private holdFrameRate(time: number): void {
    this.counted.since ||= time;
    this.counted.frames++;
    const elapsed = time - this.counted.since;
    if (elapsed < 1500) {
      return;
    }
    const rate = this.counted.frames / (elapsed / 1000);
    this.counted = { frames: 0, since: time };
    if (rate < 55 && this.resolution > LOWEST_RESOLUTION) {
      this.resolution = Math.max(LOWEST_RESOLUTION, this.resolution * 0.85);
      this.applySize();
    }
  }

  private applySize(): void {
    const ratio = Math.min(window.devicePixelRatio, 1.5) * this.resolution;
    const { width, height } = this.size;
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.composer.setPixelRatio(ratio);
    this.composer.setSize(width, height);
  }

  /** Frames the bench in the part of the canvas that no plate covers. */
  private fit(): void {
    const { width, height } = this.size;
    const { top, right, bottom, left } = this.insets;
    const nx = (x: number) => (x / width) * 2 - 1;
    const ny = (y: number) => 1 - (y / height) * 2;
    const back = this.model?.mounts.some((item) => item.row === 'back');
    // Names stand above the back row and hang below the front one; keep room for them.
    const box = {
      left: nx(left),
      right: nx(width - right),
      top: ny(top + (back ? 56 : 0)),
      bottom: ny(height - bottom - 24),
    };
    const points = [
      [-7.4, 2.4, 0],
      [-7, -0.5, 1.2],
      [7, -0.4, 0.8],
      [7, 2.6, 0],
      ...(back
        ? [
            [-6.4, 3.4, BACK_ROW],
            [6, 3.4, BACK_ROW],
          ]
        : [[0, 3.3, 0]]),
    ].map(([x, y, z]) => new THREE.Vector3(x, y, z));
    // A squarer frame gets a more diagonal view, which puts the mounts further apart.
    const across = width - left - right;
    const squat = across > 800 && across / Math.max(1, height - top - bottom) > 1.9;
    const direction = new THREE.Vector3(
      ...(squat ? [-0.6, 0.5, 0.95] : [-1.15, 0.85, 0.8]),
    ).normalize();
    const distance = 26;
    const look = new THREE.Vector3(0.2, 1, back ? -1.2 : 0);
    const camera = this.camera;
    camera.aspect = width / height;
    camera.fov = 24;
    for (let pass = 0; pass < 60; pass++) {
      camera.position.copy(look).addScaledVector(direction, distance);
      camera.lookAt(look);
      camera.updateMatrixWorld();
      camera.updateProjectionMatrix();
      const seen = points.map((point) => point.clone().project(camera));
      const xs = seen.map((point) => point.x);
      const ys = seen.map((point) => point.y);
      const [l, r] = [Math.min(...xs), Math.max(...xs)];
      const [b, t] = [Math.min(...ys), Math.max(...ys)];
      const scale = distance * Math.tan((camera.fov * Math.PI) / 360);
      const across = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
      look.addScaledVector(
        across,
        ((l + r) / 2 - (box.left + box.right) / 2) * scale * camera.aspect * 0.6,
      );
      look.addScaledVector(up, ((b + t) / 2 - (box.top + box.bottom) / 2) * scale * 0.6);
      const excess = Math.max((r - l) / (box.right - box.left), (t - b) / (box.top - box.bottom));
      camera.fov *= 1 + (excess - 1) * 0.5;
    }
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
    this.publishAnchors();
  }

  private publishAnchors(): void {
    const at = (x: number, y: number, z: number): Point => {
      const point = new THREE.Vector3(x, y, z).project(this.camera);
      return {
        x: ((point.x + 1) / 2) * this.size.width,
        y: ((1 - point.y) / 2) * this.size.height,
      };
    };
    this.onAnchors({
      // Across comes from the lens itself, so a label never drifts off its own mount.
      mounts: Object.fromEntries(
        this.placed(this.model?.mounts ?? []).map(({ item, x, z }) => {
          const lens = at(x, BEAM_HEIGHT, z);
          return [
            item.id,
            z
              ? { x: lens.x, y: at(x, 3.05, z).y, stem: at(x, 2.45, z).y }
              : { x: lens.x, y: at(x, -0.05, 0.95).y, stem: at(x, 0.2, 0).y },
          ];
        }),
      ),
      lamp: { x: at(SOURCE_X - 0.5, BEAM_HEIGHT, 0).x, y: at(SOURCE_X - 0.5, -0.05, 0.95).y },
      source: at(SOURCE_X - 1, BEAM_HEIGHT, 0),
      sink: at(SINK_X + 0.5, BEAM_HEIGHT, 0),
    });
  }

  private placed(mounts: Mount[]): { item: Mount; x: number; z: number }[] {
    const back = mounts.filter((item) => item.row === 'back');
    return mounts.map((item) => {
      if (item.row === 'front') {
        return { item, x: stationX(item.station!), z: 0 };
      }
      const share = back.length > 1 ? back.indexOf(item) / (back.length - 1) : 0.5;
      return { item, x: -4.75 + share * 9.75, z: BACK_ROW };
    });
  }

  private buildHardware(model: SceneModel): void {
    const tints = model.mounts.map((item) =>
      item.station && model.finding?.evidence.has(item.station) ? MOUNT_LIGHT[item.station] : null,
    );
    const key = JSON.stringify(
      model.mounts.map((item, index) => [item.id, item.row, tints[index]]),
    );
    if (key === this.hardwareKey) {
      return;
    }
    this.hardwareKey = key;
    this.clear(this.hardware);

    const parts = new Parts();
    const placed = this.placed(model.mounts);
    rail(parts, this.surfaces, this.scaleSurface, 0);
    if (placed.some(({ z }) => z)) {
      rail(parts, this.surfaces, this.scaleSurface, BACK_ROW);
    }
    ends(parts, this.surfaces, SOURCE_X, SINK_X);
    placed.forEach(({ x, z }, index) => mount(parts, this.surfaces, x, z, this.rim(tints[index])));
    this.hardware.add(...parts.build(), this.lenses(placed, tints));
    this.renderer.shadowMap.needsUpdate = true;
    this.fit();
  }

  /** All the lenses in one draw, each tinted by the light it added. */
  private lenses(
    placed: { x: number; z: number }[],
    tints: (string | null)[],
  ): THREE.InstancedMesh {
    const glass = new THREE.MeshPhysicalMaterial({
      transmission: 1,
      thickness: 0.55,
      ior: 1.52,
      roughness: 0,
      dispersion: 3,
      iridescence: 0.7,
      iridescenceIOR: 1.8,
      envMapIntensity: 1.5,
      clearcoat: 1,
    });
    const mesh = new THREE.InstancedMesh(lensGeometry(), glass, placed.length);
    const turn = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2));
    placed.forEach(({ x, z }, index) => {
      const scale = z ? 0.86 : 1;
      mesh.setMatrixAt(
        index,
        new THREE.Matrix4().compose(
          new THREE.Vector3(x, BEAM_HEIGHT, z),
          turn,
          new THREE.Vector3(scale, scale, scale),
        ),
      );
      const tint = tints[index];
      mesh.setColorAt(
        index,
        new THREE.Color('#eef4fa').lerp(new THREE.Color(tint ?? '#eef4fa'), 0.25),
      );
    });
    return mesh;
  }

  private rim(color: string | null): THREE.MeshBasicMaterial | null {
    if (!color) {
      return null;
    }
    let material = this.lit.get(color);
    if (!material) {
      material = new THREE.MeshBasicMaterial({
        color: new THREE.Color(color).multiplyScalar(1.15),
      });
      this.lit.set(color, material);
    }
    return material;
  }

  /** The finding's path, exactly as beamFor describes it, plus what the agents did. */
  private buildLight(model: SceneModel): void {
    const key = JSON.stringify([
      model.finding && beamFor(model.finding),
      model.challengedAt,
      model.exchange,
      model.mounts.map((item) => item.id),
    ]);
    if (key === this.lightKey) {
      return;
    }
    this.lightKey = key;
    this.clear(this.light);
    this.focusStart = performance.now();
    this.flow.focus.value = this.moving ? 0 : 1;
    if (!model.finding) {
      return;
    }

    const shape = beamFor(model.finding);
    for (const segment of shape.segments) {
      const [a, b] = segment.spread.map((offset) => offset * 0.42);
      const from = new THREE.Vector3(xOf(segment.from), BEAM_HEIGHT + a * 0.5, a);
      const to = new THREE.Vector3(xOf(segment.to), BEAM_HEIGHT + b * 0.5, b);
      this.addPath(from, to, segment.light, segment.texture === 'diffuse');
    }
    const end = shape.scatterAt === null ? SINK_X : xOf(shape.scatterAt);
    if (shape.scatterAt !== null) {
      this.addScatter(end);
    }
    this.addAtmosphere(shape.segments);
    if (model.challengedAt) {
      this.addFilter(stationX(model.challengedAt) - 1.1);
    }
    if (model.exchange) {
      this.addThread(model.mounts, model.exchange);
    }
  }

  /** Dust in the beam and light on the table, only where the beam is. */
  private addAtmosphere(segments: Segment[]): void {
    let covered = 0;
    for (const segment of segments) {
      // Converging threads overlap; the first one lights that stretch.
      if (segment.to <= covered) {
        continue;
      }
      covered = segment.to;
      const [from, to] = [xOf(segment.from), xOf(segment.to)];
      const diffuse = segment.texture === 'diffuse';
      this.light.add(
        spill(this.flow, from, to, LIGHT_COLOR[segment.light], diffuse ? 1.5 : 0.8),
        dust(this.flow, from, to, diffuse ? 0.5 : 0.12),
      );
    }
  }

  private addPath(from: THREE.Vector3, to: THREE.Vector3, light: Light, diffuse: boolean): void {
    const color = LIGHT_COLOR[light];
    const layers: [number, number, number][] = diffuse
      ? [
          // radius, strength, falloff
          [0.46, 0.3, 2.2],
          [0.18, 0.32, 1.4],
        ]
      : [
          [0.17, 0.42, 2],
          [0.045, light === 'white' ? 2 : 1.5, 0.9],
        ];
    for (const [radius, strength, falloff] of layers) {
      this.light.add(
        beam(this.flow, from, to, [radius, radius], {
          color,
          strength,
          falloff,
          smoke: diffuse ? 0.85 : 0.35,
        }),
      );
    }
  }

  /** Rays thrown off where the claim is refuted. */
  private addScatter(x: number): void {
    const origin = new THREE.Vector3(x, BEAM_HEIGHT, 0);
    for (const [dx, dy, dz] of [
      [0.5, 1, 0.3],
      [1.1, 0.5, -0.6],
      [1.2, -0.1, 0.7],
      [0.7, -0.7, -0.2],
      [-0.2, 0.9, -0.8],
      [0.3, 0.2, 1.1],
    ]) {
      const tip = origin.clone().add(new THREE.Vector3(dx, dy, dz).multiplyScalar(1.35));
      this.light.add(
        beam(this.flow, origin, tip, [0.07, 0.006], {
          color: '#aebfd6',
          strength: 2.2,
          falloff: 0.8,
          smoke: 0.2,
        }),
      );
    }
  }

  /** A challenge puts a filter in the path. */
  private addFilter(x: number): void {
    const parts = new Parts();
    parts.add(
      new THREE.TorusGeometry(0.34, 0.04, 10, 48),
      this.surfaces.rim,
      [x, BEAM_HEIGHT, 0],
      [0, Math.PI / 2, 0],
    );
    parts.add(
      new THREE.CylinderGeometry(0.32, 0.32, 0.04, 48),
      this.surfaces.black,
      [x, BEAM_HEIGHT, 0],
      [0, 0, Math.PI / 2],
    );
    parts.add(new THREE.CylinderGeometry(0.05, 0.05, BEAM_HEIGHT - 0.6, 16), this.surfaces.steel, [
      x,
      (BEAM_HEIGHT - 0.1) / 2,
      0,
    ]);
    this.light.add(...parts.build());
    this.renderer.shadowMap.needsUpdate = true;
  }

  private addThread(mounts: Mount[], exchange: { from: string; to: string }): void {
    const placed = this.placed(mounts);
    const find = (id: string) => placed.find(({ item }) => item.id === id);
    const from = find(exchange.from);
    const to = find(exchange.to);
    if (!from || !to) {
      return;
    }
    // An arc above the beam, so the two never read as one path.
    const start = new THREE.Vector3(from.x, BEAM_HEIGHT + 0.7, from.z);
    const finish = new THREE.Vector3(to.x, BEAM_HEIGHT + 0.7, to.z);
    const middle = start
      .clone()
      .lerp(finish, 0.5)
      .add(new THREE.Vector3(0, 0.8, 0));
    for (const [a, b] of [
      [start, middle],
      [middle, finish],
    ]) {
      this.light.add(
        beam(this.flow, a, b, [0.03, 0.03], {
          color: LIGHT_COLOR.ai,
          strength: 1.3,
          falloff: 0.8,
          smoke: 0.2,
        }),
      );
    }
  }

  private table(): THREE.Mesh {
    const map = canvasTexture(128, 128, (context) => {
      context.fillStyle = '#fff';
      context.fillRect(0, 0, 128, 128);
      context.fillStyle = '#8d959e';
      context.beginPath();
      context.arc(64, 66, 12, 0, 7);
      context.fill();
      context.fillStyle = '#050608';
      context.beginPath();
      context.arc(64, 64, 10, 0, 7);
      context.fill();
    });
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.repeat.set(140, 112);
    const table = new THREE.Mesh(
      new THREE.PlaneGeometry(112, 90),
      new THREE.MeshPhysicalMaterial({
        color: '#2b313a',
        metalness: 0.45,
        roughness: 0.42,
        map,
        envMapIntensity: 0.32,
      }),
    );
    table.rotation.x = -Math.PI / 2;
    table.position.z = -6;
    table.receiveShadow = true;
    return table;
  }

  private keyLight(): THREE.DirectionalLight {
    const light = new THREE.DirectionalLight('#fff3e4', 2.4);
    light.position.set(-7, 12, 5);
    light.castShadow = true;
    light.shadow.mapSize.set(1024, 1024);
    Object.assign(light.shadow.camera, { left: -11, right: 11, top: 9, bottom: -9 });
    light.shadow.radius = 6;
    light.shadow.normalBias = 0.03;
    return light;
  }

  /** Frees a group's geometry and the materials made for it; shared surfaces are kept. */
  private clear(group: THREE.Group): void {
    const shared = new Set<THREE.Material>([
      ...Object.values(this.surfaces),
      ...this.lit.values(),
      this.scaleSurface,
    ]);
    group.traverse((object) => {
      if (object instanceof THREE.Mesh || object instanceof THREE.Points) {
        object.geometry.dispose();
        const material = object.material as THREE.Material;
        if (!shared.has(material)) {
          material.dispose();
        }
      }
    });
    group.clear();
  }
}
