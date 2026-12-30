/** The one beam: wide and hazy ahead of its head, narrowed by every lens behind it. */
import * as THREE from 'three';

export interface Light {
  time: { value: number };
  /** Where the light has reached, along the rail. */
  head: { value: number };
  /** 1 while work goes on: bright pulses travel only then. */
  pulse: { value: number };
  /** 1 once the light has arrived at the report. */
  arrived: { value: number };
  strength: { value: number };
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

const additive = { depthWrite: false, blending: THREE.AdditiveBlending };

export interface BeamShape {
  from: number;
  to: number;
  height: number;
  radii: [number, number];
  color: string;
  strength: number;
  /** Higher values tighten the glow towards the middle. */
  falloff: number;
  smoke: number;
  pulse: number;
  /** Drawn ahead of the head of the light, or behind it. */
  ahead: boolean;
}

export function beam(light: Light, shape: BeamShape): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    ...additive,
    // The shape is passed in, not written into the code, so all beams share one program.
    uniforms: {
      ...light,
      color: { value: new THREE.Color(shape.color) },
      falloff: { value: shape.falloff },
      smoke: { value: shape.smoke },
      glow: { value: shape.strength },
      surge: { value: shape.pulse },
      ahead: { value: shape.ahead },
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
      uniform float time, head, pulse, arrived, strength, falloff, smoke, glow, surge;
      uniform bool ahead;
      varying vec3 n, v, w;
      void main() {
        if (ahead ? w.x < head : w.x > head) discard;
        float body = pow(clamp(abs(dot(normalize(n), normalize(v))), 0., 1.), falloff);
        float mist = noise(w * vec3(1.2, 2.6, 2.6) - vec3(time * .8, 0., time * .15)) * .65
                   + noise(w * vec3(3.2, 7., 7.) - vec3(time * 1.4, time * .2, 0.)) * .35;
        float x = fract((w.x + 7.4 - time * 2.4) / 6.2);
        float wave = exp(-pow((x - .5) * 9., 2.)) * pulse;
        float reach = ahead ? exp(-(w.x - head) * .42) * (1. - arrived) * strength : strength;
        gl_FragColor = vec4(color * body * reach * glow
          * (mix(1., mist * 1.9, smoke) + wave * surge), 1.);
        ${FINISH}
      }`,
  });
  const [start, end] = shape.radii;
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(end, start, shape.to - shape.from, 48, 1, true),
    material,
  );
  mesh.rotation.z = -Math.PI / 2;
  mesh.position.set((shape.from + shape.to) / 2, shape.height, 0);
  mesh.renderOrder = 5;
  return mesh;
}

/** What the beam throws on the table, rippled like light through water. */
export function spill(light: Light): THREE.Mesh {
  const material = new THREE.ShaderMaterial({
    ...additive,
    uniforms: { ...light },
    vertexShader: `varying vec3 w; void main() {
      w = (modelMatrix * vec4(position, 1.)).xyz;
      gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.); }`,
    fragmentShader: /* glsl */ `
      ${NOISE}
      uniform float time, head, arrived, strength;
      varying vec3 w;
      void main() {
        float d = w.x - head;
        float width = d > 0. ? 1.5 + d * .12 : .7;
        float fall = exp(-pow(w.z / width, 2.)) * smoothstep(-8., -6.8, w.x)
          * (d > 0. ? exp(-d * .5) * (1. - arrived) : .5) * strength;
        float a = noise(vec3(w.xz * 2.4 - vec2(time * .7, 0.), time * .25));
        float b = noise(vec3(w.xz * 2.4 + vec2(3., time * .3) - vec2(time * .5, 0.), time * .2 + 9.));
        float caustic = pow(1. - abs(a - b), 6.);
        gl_FragColor = vec4(vec3(.16, .4, 1.) * fall * (.06 + caustic * .15), 1.);
        ${FINISH}
      }`,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(32, 8), material);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.set(8, 0.012, 0);
  mesh.renderOrder = 2;
  return mesh;
}
