import {
  AmbientLight,
  BoxGeometry,
  BufferGeometry,
  CylinderGeometry,
  DirectionalLight,
  DoubleSide,
  EdgesGeometry,
  Group,
  LineBasicMaterial,
  LineSegments,
  Material,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Object3D,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
} from 'three';

import { LIGHT_COLOR, STATIONS, Segment, beamFor } from './beam';
import { ELEMENTS, Finding } from './state';

const LENGTH = 12;
const LANE_GAP = 1.1;
const HEIGHT = 0.7;
const FOCUS_MS = 600;
/** Below this canvas width there is no room for the status words. */
export const NARROW = 560;

/** A point on screen, as percentages of the canvas, for HTML labels. */
export interface Anchor {
  x: number;
  y: number;
}

export interface Anchors {
  elements: Anchor[];
  sources: Anchor[];
  sinks: Anchor[];
}

export interface FrameReport {
  framesPerSecond: number;
  drawCalls: number;
  renderer: string;
  pixels: string;
}

const xOf = (position: number) => (position - 0.5) * LENGTH;
const easeOut = (t: number) => 1 - Math.pow(1 - t, 4);

/** The bench in 3D. It renders only when something changes. */
export class BenchScene {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  private readonly camera = new PerspectiveCamera(30, 2, 0.1, 100);
  private readonly fixtures = new Group();
  private readonly beams = new Group();
  private lanes = 0;
  private width = 1;
  private selected: string | null = null;
  private findings: Finding[] = [];
  private fading: { material: MeshBasicMaterial; opacity: number }[] = [];
  private frame = 0;

  constructor(
    canvas: HTMLCanvasElement,
    private readonly moved: (anchors: Anchors) => void,
  ) {
    this.renderer = new WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    const key = new DirectionalLight('#ffffff', 2.2);
    // One light, upper left, as everywhere else in the interface.
    key.position.set(-6, 8, 4);
    this.scene.add(new AmbientLight('#aab4c0', 0.9), key, this.fixtures, this.beams);
  }

  resize(width: number, height: number): void {
    this.width = Math.max(width, 1);
    this.renderer.setSize(width, height, false);
    this.camera.aspect = width / height;
    this.aim();
    this.draw();
  }

  show(findings: Finding[], selected: string | null, animate: boolean): void {
    const previous = new Map(this.findings.map((finding) => [finding.id, shapeOf(finding)]));
    this.findings = findings;
    this.selected = selected;
    if (findings.length !== this.lanes) {
      this.lanes = findings.length;
      this.buildFixtures();
      this.aim();
    }
    this.clear(this.beams);
    this.fading = [];
    findings.forEach((finding, index) => {
      const changed =
        animate && previous.has(finding.id) && previous.get(finding.id) !== shapeOf(finding);
      this.buildBeam(finding, this.zOf(index), changed);
    });
    cancelAnimationFrame(this.frame);
    if (this.fading.length) {
      this.fadeIn();
    } else {
      this.draw();
    }
  }

  /** Renders continuously for a few seconds, moving the camera, and counts frames. */
  measure(seconds: number): Promise<FrameReport> {
    cancelAnimationFrame(this.frame);
    return new Promise((done) => {
      let frames = 0;
      let start = 0;
      const tick = (now: number) => {
        start ||= now;
        const elapsed = (now - start) / 1000;
        this.aim(Math.sin(elapsed * 1.5) * 0.12);
        this.renderer.render(this.scene, this.camera);
        frames++;
        if (elapsed < seconds) {
          this.frame = requestAnimationFrame(tick);
          return;
        }
        const gl = this.renderer.getContext();
        const info = gl.getExtension('WEBGL_debug_renderer_info');
        const report = {
          framesPerSecond: Math.round(((frames - 1) / elapsed) * 10) / 10,
          drawCalls: this.renderer.info.render.calls,
          renderer: String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER)),
          pixels: `${gl.drawingBufferWidth} × ${gl.drawingBufferHeight}`,
        };
        this.aim();
        this.draw();
        done(report);
      };
      this.frame = requestAnimationFrame(tick);
    });
  }

  dispose(): void {
    cancelAnimationFrame(this.frame);
    this.clear(this.fixtures);
    this.clear(this.beams);
    this.renderer.dispose();
  }

  private zOf(index: number): number {
    return (index - (this.lanes - 1) / 2) * LANE_GAP;
  }

  private aim(yaw = 0): void {
    const depth = (Math.max(this.lanes, 1) - 1) * LANE_GAP;
    const elevation = 0.7;
    const angle = -0.13 + yaw;
    const away = new Vector3(
      Math.sin(angle) * Math.cos(elevation),
      Math.sin(elevation),
      Math.cos(angle) * Math.cos(elevation),
    );
    // Everything that must stay in frame: both ends of the outer lanes and the lens tops.
    const corners = [-1, 1].flatMap((side) => [
      new Vector3(xOf(STATIONS[0]), HEIGHT, (side * depth) / 2),
      new Vector3(xOf(STATIONS[STATIONS.length - 1]), HEIGHT, (side * depth) / 2),
      new Vector3(xOf(STATIONS[1]), HEIGHT + 0.7, (side * (depth + 0.9)) / 2),
      new Vector3((side * LENGTH) / 2, 0, depth / 2 + 0.8),
    ]);
    // Room on the left for lane numbers and on the right for the status words.
    const wide = this.width >= NARROW;
    const left = -1 + (wide ? 90 : 80) / this.width;
    const right = 1 - (wide ? 340 : 80) / this.width;
    const top = 0.84;

    let distance = 4;
    const target = new Vector3(0, 0.3, 0);
    for (let step = 0; step < 24; step++) {
      this.camera.position.copy(away).multiplyScalar(distance).add(target);
      this.camera.lookAt(target);
      this.camera.updateProjectionMatrix();
      this.camera.updateMatrixWorld();
      const points = corners.map((corner) => corner.clone().project(this.camera));
      const xs = points.map((point) => point.x);
      const ys = points.map((point) => point.y);
      const fill = Math.max(
        (Math.max(...xs) - Math.min(...xs)) / (right - left),
        (Math.max(...ys) - Math.min(...ys)) / (2 * top),
      );
      // Slide the view so the bench sits in the middle of the room left for it.
      const offX = (Math.max(...xs) + Math.min(...xs)) / 2 - (left + right) / 2;
      const offY = (Math.max(...ys) + Math.min(...ys)) / 2;
      const half = Math.tan((this.camera.fov * Math.PI) / 360) * distance;
      const across = new Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
      const up = new Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
      target.addScaledVector(across, offX * half * this.camera.aspect);
      target.addScaledVector(up, offY * half);
      distance *= 1 + (fill - 1) * 0.8;
    }
  }

  private buildFixtures(): void {
    this.clear(this.fixtures);
    const depth = (this.lanes - 1) * LANE_GAP + 0.9;
    const metal = new MeshStandardMaterial({ color: '#7d8590', metalness: 0.75, roughness: 0.4 });
    const dark = new MeshStandardMaterial({ color: '#2b3036', metalness: 0.6, roughness: 0.6 });
    const glass = new MeshStandardMaterial({
      color: '#cfe0f0',
      metalness: 0.1,
      roughness: 0.08,
      transparent: true,
      opacity: 0.13,
      depthWrite: false,
      side: DoubleSide,
    });

    const scale: Vector3[] = [];
    for (const z of [-depth / 2 - 0.25, depth / 2 + 0.25]) {
      const rail = new Mesh(new BoxGeometry(LENGTH + 0.4, 0.14, 0.2), dark);
      rail.position.set(0, -0.07, z);
      this.fixtures.add(rail);
    }
    // The engraved scale along the front rail.
    for (let tick = 0; tick <= 120; tick++) {
      const x = xOf(tick / 120);
      const length = tick % 10 === 0 ? 0.16 : 0.07;
      const z = depth / 2 + 0.33;
      scale.push(new Vector3(x, 0.002, z), new Vector3(x, 0.002, z - length));
    }
    this.fixtures.add(
      new LineSegments(
        new BufferGeometry().setFromPoints(scale),
        new LineBasicMaterial({ color: '#8b939c' }),
      ),
    );

    const rim = new LineBasicMaterial({ color: '#aab6c4', transparent: true, opacity: 0.5 });
    ELEMENTS.forEach((_, index) => {
      const x = xOf(STATIONS[index + 1]);
      // A cylindrical lens lying across the lanes, held at both ends.
      const shape = new CylinderGeometry(0.42, 0.42, depth, 48, 1, false);
      shape.rotateX(Math.PI / 2);
      shape.scale(0.24, 1, 1);
      const lens = new Mesh(shape, glass);
      const edges = new LineSegments(new EdgesGeometry(shape, 20), rim.clone());
      lens.position.set(x, HEIGHT, 0);
      edges.position.copy(lens.position);
      this.fixtures.add(lens, edges);
      for (const z of [-depth / 2, depth / 2]) {
        const post = new Mesh(new BoxGeometry(0.07, HEIGHT - 0.3, 0.1), metal);
        post.position.set(x, (HEIGHT - 0.3) / 2, z);
        const clamp = new Mesh(new BoxGeometry(0.28, 0.12, 0.16), metal);
        clamp.position.set(x, HEIGHT - 0.36, z);
        this.fixtures.add(post, clamp);
      }
    });
  }

  private buildBeam(finding: Finding, z: number, changed: boolean): void {
    const beam = beamFor(finding);
    const emphasis = this.selected === null || this.selected === finding.id ? 1 : 0.55;
    const add = (object: Object3D, material: MeshBasicMaterial) => {
      material.opacity *= emphasis;
      if (changed) {
        this.fading.push({ material, opacity: material.opacity });
        material.opacity = 0;
      }
      this.beams.add(object);
    };
    for (const segment of beam.segments) {
      const layers: [number, number][] =
        segment.texture === 'diffuse'
          ? [
              [0.2, 0.06],
              [0.125, 0.11],
              [0.06, 0.45],
            ]
          : [[0.034, 1]];
      for (const [radius, opacity] of layers) {
        const material = new MeshBasicMaterial({
          color: LIGHT_COLOR[segment.light],
          transparent: true,
          opacity,
          depthWrite: false,
        });
        add(rod(...ends(segment, z), radius, material), material);
      }
    }
    for (const x of [STATIONS[0], STATIONS[STATIONS.length - 1]]) {
      const post = new MeshBasicMaterial({ color: '#8b939c', transparent: true, opacity: 1 });
      const base = new Vector3(xOf(x), 0, z);
      add(rod(base, base.clone().setY(HEIGHT + 0.18), 0.035, post), post);
    }
    if (beam.scatterAt !== null) {
      const from = new Vector3(xOf(beam.scatterAt), HEIGHT, z);
      for (const [dx, dy, dz] of [
        [0.55, 0.5, -0.2],
        [0.75, 0.15, 0.3],
        [0.6, -0.3, -0.35],
        [0.4, 0.3, 0.4],
      ]) {
        const material = new MeshBasicMaterial({
          color: '#b6bcc3',
          transparent: true,
          opacity: 0.85,
        });
        add(rod(from, from.clone().add(new Vector3(dx, dy, dz)), 0.014, material), material);
      }
    }
  }

  private fadeIn(): void {
    let start = 0;
    const tick = (now: number) => {
      start ||= now;
      const progress = Math.min((now - start) / FOCUS_MS, 1);
      for (const { material, opacity } of this.fading) {
        material.opacity = opacity * easeOut(progress);
      }
      this.draw();
      if (progress < 1) {
        this.frame = requestAnimationFrame(tick);
      }
    };
    this.frame = requestAnimationFrame(tick);
  }

  private draw(): void {
    this.renderer.render(this.scene, this.camera);
    const project = (position: number, y: number, z: number): Anchor => {
      const point = new Vector3(xOf(position), y, z).project(this.camera);
      return { x: (point.x + 1) * 50, y: (1 - point.y) * 50 };
    };
    const back = this.zOf(0) - 0.45;
    this.moved({
      elements: ELEMENTS.map((_, i) => project(STATIONS[i + 1], HEIGHT + 0.55, back)),
      sources: this.findings.map((_, i) => project(STATIONS[0], HEIGHT, this.zOf(i))),
      sinks: this.findings.map((_, i) =>
        project(STATIONS[STATIONS.length - 1], HEIGHT, this.zOf(i)),
      ),
    });
  }

  private clear(group: Group): void {
    for (const child of [...group.children] as Mesh[]) {
      child.geometry.dispose();
      (child.material as Material).dispose();
      group.remove(child);
    }
  }
}

function shapeOf(finding: Finding): string {
  return `${finding.status}:${[...finding.evidence].join()}:${finding.missing}`;
}

function ends(segment: Segment, z: number): [Vector3, Vector3] {
  const spread = 0.27;
  return [
    new Vector3(xOf(segment.from), HEIGHT, z + segment.spread[0] * spread),
    new Vector3(xOf(segment.to), HEIGHT, z + segment.spread[1] * spread),
  ];
}

/** A cylinder from one point to another. */
function rod(from: Vector3, to: Vector3, radius: number, material: Material): Mesh {
  const direction = to.clone().sub(from);
  const mesh = new Mesh(
    new CylinderGeometry(radius, radius, direction.length(), 12, 1, true),
    material,
  );
  mesh.position.copy(from).add(to).multiplyScalar(0.5);
  mesh.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), direction.normalize());
  return mesh;
}
