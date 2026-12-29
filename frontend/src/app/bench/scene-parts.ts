import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

/** Height of the beam above the table. */
export const BEAM_HEIGHT = 1.72;
export const BACK_ROW = -3.7;

const material = (color: string, metalness: number, roughness: number, extra = {}) =>
  new THREE.MeshPhysicalMaterial({ color, metalness, roughness, ...extra });

export function materials() {
  return {
    black: material('#4a525c', 0.62, 0.3, { clearcoat: 1, clearcoatRoughness: 0.12 }),
    steel: material('#c6ccd3', 1, 0.14),
    dark: material('#5d6671', 0.6, 0.3, { clearcoat: 0.6 }),
    rim: material('#e2e7ec', 1, 0.08),
    rail: material('#76808b', 0.62, 0.3),
    railTop: material('#939ca6', 0.65, 0.26),
  };
}

export type Materials = ReturnType<typeof materials>;

/** Collects the still parts and draws each material once. */
export class Parts {
  private readonly byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();
  private readonly matrix = new THREE.Matrix4();

  add(
    geometry: THREE.BufferGeometry,
    into: THREE.Material,
    position: [number, number, number],
    rotation: [number, number, number] = [0, 0, 0],
    parent?: THREE.Matrix4,
  ): void {
    this.matrix.compose(
      new THREE.Vector3(...position),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
      new THREE.Vector3(1, 1, 1),
    );
    if (parent) {
      this.matrix.premultiply(parent);
    }
    const list = this.byMaterial.get(into) ?? [];
    list.push(geometry.clone().applyMatrix4(this.matrix));
    geometry.dispose();
    this.byMaterial.set(into, list);
  }

  build(): THREE.Mesh[] {
    return [...this.byMaterial].map(([surface, geometries]) => {
      const mesh = new THREE.Mesh(mergeGeometries(geometries), surface);
      geometries.forEach((geometry) => geometry.dispose());
      mesh.castShadow = mesh.receiveShadow = true;
      return mesh;
    });
  }
}

export function canvasTexture(
  width: number,
  height: number,
  draw: (context: CanvasRenderingContext2D) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  draw(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

/** A rail with its engraved scale. */
export function rail(parts: Parts, surfaces: Materials, scale: THREE.Material, z: number): void {
  const length = z ? 12.4 : 14.2;
  parts.add(new THREE.BoxGeometry(length, 0.14, 0.66), surfaces.rail, [0, 0.07, z]);
  parts.add(new THREE.BoxGeometry(length, 0.12, 0.34), surfaces.railTop, [0, 0.2, z]);
  parts.add(
    new THREE.PlaneGeometry(length, 0.16),
    scale,
    [0, 0.145, z + 0.245],
    [-Math.PI / 2, 0, 0],
  );
}

export function scaleMaterial(): THREE.MeshPhysicalMaterial {
  const map = canvasTexture(2048, 32, (context) => {
    context.fillStyle = '#707a85';
    context.fillRect(0, 0, 2048, 32);
    context.fillStyle = '#fff';
    for (let tick = 0; tick <= 140; tick++) {
      context.fillRect((tick * 2048) / 140, 0, 2, tick % 10 ? (tick % 5 ? 10 : 16) : 26);
    }
  });
  return material('#ffffff', 0.4, 0.4, { map });
}

const ring = (segments: number) =>
  new THREE.LatheGeometry(
    [
      [0.62, -0.13],
      [0.66, -0.17],
      [0.73, -0.17],
      [0.765, -0.135],
      [0.765, 0.135],
      [0.73, 0.17],
      [0.66, 0.17],
      [0.62, 0.13],
      [0.62, -0.13],
    ].map(([x, y]) => new THREE.Vector2(x, y)),
    segments,
  );

export function lensGeometry(): THREE.BufferGeometry {
  const profile: THREE.Vector2[] = [];
  for (let step = 0; step <= 20; step++) {
    const a = step / 20;
    profile.push(new THREE.Vector2(a * 0.62, 0.17 * (1 - a * a) + 0.02));
  }
  for (let step = 20; step >= 0; step--) {
    const a = step / 20;
    profile.push(new THREE.Vector2(a * 0.62, -0.17 * (1 - a * a) - 0.02));
  }
  return new THREE.LatheGeometry(profile, 64);
}

/** The frame that holds a lens: its axis lies along the beam. */
export function holder(x: number, z: number, scale: number): THREE.Matrix4 {
  return new THREE.Matrix4().compose(
    new THREE.Vector3(x, BEAM_HEIGHT, z),
    new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2)),
    new THREE.Vector3(scale, scale, scale),
  );
}

/** A round lens mount on its carriage. `lit` is the colour of the light it added. */
export function mount(
  parts: Parts,
  surfaces: Materials,
  x: number,
  z: number,
  lit: THREE.Material | null,
): void {
  const scale = z ? 0.86 : 1;
  parts.add(new THREE.BoxGeometry(0.78, 0.22, 0.8), surfaces.dark, [x, 0.35, z]);
  parts.add(
    new THREE.CylinderGeometry(0.1, 0.1, 0.14, 24),
    surfaces.steel,
    [x, 0.35, z + 0.47],
    [Math.PI / 2, 0, 0],
  );
  parts.add(new THREE.CylinderGeometry(0.12, 0.14, 0.22, 24), surfaces.black, [x, 0.56, z]);
  parts.add(new THREE.CylinderGeometry(0.07, 0.07, 0.5, 24), surfaces.steel, [
    x,
    z ? 0.84 : 0.76,
    z,
  ]);
  const frame = holder(x, z, scale);
  parts.add(ring(64), surfaces.black, [0, 0, 0], [0, 0, 0], frame);
  for (const y of [-0.06, 0, 0.06]) {
    parts.add(
      new THREE.TorusGeometry(0.768, 0.014, 8, 64),
      surfaces.dark,
      [0, y, 0],
      [Math.PI / 2, 0, 0],
      frame,
    );
  }
  for (const y of [-0.172, 0.172]) {
    parts.add(
      new THREE.TorusGeometry(0.655, lit ? 0.018 : 0.011, 8, 64),
      lit ?? surfaces.rim,
      [0, y, 0],
      [Math.PI / 2, 0, 0],
      frame,
    );
  }
}

/** The lamp at the source and the detector at the sink. */
export function ends(parts: Parts, surfaces: Materials, sourceX: number, sinkX: number): void {
  for (const [x, direction] of [
    [sourceX - 0.05, -1],
    [sinkX + 0.05, 1],
  ]) {
    const body = direction < 0 ? 0.95 : 0.4;
    parts.add(new THREE.BoxGeometry(body, 0.52, 0.52), surfaces.black, [
      x + (direction * body) / 2,
      BEAM_HEIGHT,
      0,
    ]);
    for (let fin = 0; fin * 0.1 < body - 0.15; fin++) {
      parts.add(new THREE.BoxGeometry(0.03, 0.58, 0.58), surfaces.dark, [
        x + direction * (body - 0.1 - fin * 0.1),
        BEAM_HEIGHT,
        0,
      ]);
    }
    parts.add(
      new THREE.CylinderGeometry(0.16, 0.16, 0.14, 32),
      surfaces.steel,
      [x, BEAM_HEIGHT, 0],
      [0, 0, Math.PI / 2],
    );
    parts.add(new THREE.CylinderGeometry(0.085, 0.085, BEAM_HEIGHT - 0.26, 16), surfaces.steel, [
      x + (direction * body) / 2,
      (BEAM_HEIGHT - 0.26) / 2,
      0,
    ]);
    parts.add(new THREE.BoxGeometry(0.7, 0.14, 0.7), surfaces.dark, [
      x + (direction * body) / 2,
      0.31,
      0,
    ]);
  }
}

/** The light of a studio, for metal and glass to reflect. */
export function studio(renderer: THREE.WebGLRenderer): THREE.Texture {
  const room = new THREE.Scene();
  room.background = new THREE.Color('#0b0d10');
  const panel = (
    color: string,
    strength: number,
    size: [number, number],
    at: [number, number, number],
  ) => {
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(...size),
      new THREE.MeshBasicMaterial({
        color: new THREE.Color(color).multiplyScalar(strength),
        side: THREE.DoubleSide,
      }),
    );
    mesh.position.set(...at);
    mesh.lookAt(0, 0, 0);
    room.add(mesh);
  };
  panel('#fff4e6', 9, [7, 3], [-6, 8, 4]);
  panel('#ffffff', 7, [1.2, 9], [-9, 2, -3]);
  panel('#dfeaff', 5, [1, 9], [9, 3, 2]);
  panel('#eaf1ff', 4, [9, 1], [0, 4, -9]);
  panel('#cfe0ff', 1.2, [14, 5], [0, -8, 0]);
  const generator = new THREE.PMREMGenerator(renderer);
  const texture = generator.fromScene(room, 0.02).texture;
  generator.dispose();
  return texture;
}
