import * as THREE from 'three';

import { BEAM_HEIGHT } from './scene-parts';

/** Uniforms every moving light shares. */
export interface Flow {
  time: { value: number };
  /** 1 while an investigation runs: bright pulses travel only then. */
  pulse: { value: number };
  /** Rises from 0 to 1 when the light changes. */
  focus: { value: number };
}

const NOISE = /* glsl */ `
  float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9, 78.2, 37.7))) * 43758.5); }
  float noise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3. - 2. * f);
    return mix(
      mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
      mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y),
      f.z);
  }`;

const FINISH = `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>`;

// Light is added to what is already there and stays in the opaque list, so glass refracts it.
const additive = { transparent: false, depthWrite: false, blending: THREE.AdditiveBlending };

export interface BeamStyle {
  color: string;
  strength: number;
  /** Higher values tighten the glow towards the middle. */
  falloff: number;
  smoke: number;
}

export function beam(
  flow: Flow,
  from: THREE.Vector3,
  to: THREE.Vector3,
  radii: [number, number],
  style: BeamStyle,
): THREE.Mesh {
  const length = from.distanceTo(to);
  const material = new THREE.ShaderMaterial({
    ...additive,
    uniforms: {
      ...flow,
      color: { value: new THREE.Color(style.color) },
      strength: { value: style.strength },
      falloff: { value: style.falloff },
      smoke: { value: style.smoke },
    },
    vertexShader: /* glsl */ `
      varying vec3 n, v, w;
      void main() {
        w = (modelMatrix * vec4(position, 1.)).xyz;
        vec4 p = modelViewMatrix * vec4(position, 1.);
        v = normalize(-p.xyz);
        n = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * p;
      }`,
    fragmentShader: /* glsl */ `
      ${NOISE}
      uniform vec3 color;
      uniform float strength, falloff, smoke, time, pulse, focus;
      varying vec3 n, v, w;
      void main() {
        float body = pow(clamp(abs(dot(normalize(n), normalize(v))), 0., 1.), falloff);
        float mist = noise(w * vec3(1.4, 3.2, 3.2) - vec3(time * .9, 0., time * .15)) * .65
                   + noise(w * vec3(3.4, 8., 8.) - vec3(time * 1.6, time * .2, 0.)) * .35;
        float x = fract((w.x + 6.35 - time * 2.4) / 6.2);
        float wave = exp(-pow((x - .5) * 9., 2.)) * pulse;
        gl_FragColor = vec4(color * body * strength * focus * (mix(1., mist * 1.9, smoke) + wave), 1.);
        ${FINISH}
      }`,
  });
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(radii[1], radii[0], length, 32, 1, true),
    material,
  );
  mesh.position.copy(from).lerp(to, 0.5);
  mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), to.clone().sub(from).normalize());
  mesh.renderOrder = 5;
  return mesh;
}

/** Motes carried along the beam between two points. */
export function dust(flow: Flow, from: number, to: number, spread: number): THREE.Points {
  const count = Math.ceil((to - from) * 14);
  const seeds = new Float32Array(count * 3);
  let seed = 7;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let index = 0; index < count; index++) {
    seeds.set([random(), random() * Math.PI * 2, Math.sqrt(random())], index * 3);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(seeds, 3));
  const material = new THREE.ShaderMaterial({
    ...additive,
    uniforms: {
      ...flow,
      start: { value: from },
      span: { value: to - from },
      spread: { value: spread },
    },
    vertexShader: /* glsl */ `
      uniform float time, start, span, spread;
      varying float glint;
      void main() {
        float r = fract(position.y * 17.3);
        float x = start + fract(position.x + time * (.012 + r * .03)) * span;
        float angle = position.y + time * .2 * (r - .5);
        vec3 at = vec3(x, ${BEAM_HEIGHT} + cos(angle) * position.z * spread, sin(angle) * position.z * spread);
        gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.);
        gl_PointSize = 1.4 + r * 2.;
        glint = .25 + .75 * abs(sin(time * (.5 + r * 1.6) + r * 40.));
      }`,
    fragmentShader: /* glsl */ `
      uniform float focus;
      varying float glint;
      void main() {
        float d = length(gl_PointCoord - .5) * 2.;
        gl_FragColor = vec4(vec3(.62, .8, 1.) * glint * focus * smoothstep(1., .1, d), 1.);
      }`,
  });
  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false;
  points.renderOrder = 6;
  return points;
}

/** Light spilled on the table under the beam, from `from` to `to`. */
export function spill(
  flow: Flow,
  from: number,
  to: number,
  color: string,
  width: number,
): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    ...additive,
    uniforms: {
      ...flow,
      color: { value: new THREE.Color(color) },
      start: { value: from },
      end: { value: to },
      width: { value: width },
    },
    vertexShader: /* glsl */ `
      varying vec3 w;
      void main() {
        w = (modelMatrix * vec4(position, 1.)).xyz;
        gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.);
      }`,
    fragmentShader: /* glsl */ `
      ${NOISE}
      uniform vec3 color;
      uniform float start, end, width, time, pulse, focus;
      varying vec3 w;
      void main() {
        float fade = exp(-pow(w.z / width, 2.)) * smoothstep(start - .15, start + .15, w.x) * (1. - smoothstep(end - .15, end + .15, w.x));
        float a = noise(vec3(w.xz * 2.6 - vec2(time * .8, 0.), time * .25));
        float b = noise(vec3(w.xz * 2.6 + vec2(3. - time * .6, time * .3), time * .2 + 9.));
        float caustic = pow(1. - abs(a - b), 6.);
        float wave = exp(-pow((fract((w.x + 6.35 - time * 2.4) / 6.2) - .5) * 9., 2.)) * pulse;
        gl_FragColor = vec4(color * fade * focus * (.05 + caustic * .11 + wave * .1), 1.);
        ${FINISH}
      }`,
  });
  const plane = new THREE.Mesh(new THREE.PlaneGeometry(20, 7), material);
  plane.rotation.x = -Math.PI / 2;
  plane.position.y = 0.012;
  plane.renderOrder = 2;
  return plane;
}
