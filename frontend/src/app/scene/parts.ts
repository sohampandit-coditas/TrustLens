/** Materials, merged geometry and studio light for the optical bench. */
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const material = (color: string, metalness: number, roughness: number, extra = {}) =>
  new THREE.MeshPhysicalMaterial({ color, metalness, roughness, ...extra });

export function materials() {
  return {
    black: material('#4a525c', 0.62, 0.3, { clearcoat: 1, clearcoatRoughness: 0.12 }),
    steel: material('#c6ccd3', 1, 0.14),
    dark: material('#5d6671', 0.6, 0.3, { clearcoat: 0.6 }),
    rail: material('#76808b', 0.62, 0.3),
    railTop: material('#939ca6', 0.65, 0.26),
  };
}

/** Collects the still parts and draws each material once. */
export class Parts {
  private readonly byMaterial = new Map<THREE.Material, THREE.BufferGeometry[]>();

  add(
    geometry: THREE.BufferGeometry,
    into: THREE.Material,
    position: [number, number, number],
    rotation: [number, number, number] = [0, 0, 0],
    parent?: THREE.Matrix4,
  ): void {
    const matrix = new THREE.Matrix4().compose(
      new THREE.Vector3(...position),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(...rotation)),
      new THREE.Vector3(1, 1, 1),
    );
    if (parent) {
      matrix.premultiply(parent);
    }
    const list = this.byMaterial.get(into) ?? [];
    list.push(geometry.clone().applyMatrix4(matrix));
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
  size: number,
  draw: (context: CanvasRenderingContext2D) => void,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  draw(canvas.getContext('2d')!);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 16;
  return texture;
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
