import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { Signal } from './entryVehicle';

// A disk-gap-band parachute: a shallow disk, an open gap and a band below it, the design that every
// NASA lander on Mars has used. Its proportions are Viking's: disk 0.73, gap 0.042 and band 0.121 of
// the nominal width, with lines 1.7 times that width long. Perseverance's was 21.5 m wide for a
// 4.5 m capsule. This capsule is 6.6 m wide, so the same ratio gives 31.5 m.
//
// Perseverance's canopy carried a message in its orange and white stripes. So does this one: ten
// stripes stand for one letter (A = 1, B = 2 ... in binary), read from the middle outward.

export const NOMINAL = 31.5;
const GORES = 80;
const VENT = NOMINAL * 0.035;
const HEM = NOMINAL * 0.325; // radius of the filled canopy at the hem of the disk
const DOME = NOMINAL * 0.15;
const GAP = NOMINAL * 0.042;
const BAND = NOMINAL * 0.121;
const LINES = NOMINAL * 1.7;
const RISER = 4.2;
const TAPER = 0.965;
// Distance from the capsule's top to the lower edge of the band.
const REACH = RISER + Math.sqrt(LINES ** 2 - (HEM * TAPER) ** 2);

const letters = (text: string) => {
  const bits: number[] = [];
  for (let i = 0; bits.length < GORES; i += 1) {
    const c = text[i % text.length];
    const n = c >= '0' && c <= '9' ? c.charCodeAt(0) - 48 + 27 : c.charCodeAt(0) - 64;
    for (let b = 9; b >= 0; b -= 1) bits.push((n >> b) & 1);
  }
  return bits;
};
const RINGS = [letters('MARS'), letters('2100'), letters('HUMANITY')];

const WHITE = new THREE.Color(0.8, 0.775, 0.72);
const ORANGE = new THREE.Color(0.80, 0.265, 0.045);

// Every point keeps its angle, its place along the cloth (0 = vent, 1 = hem, 1..2 = band) and its
// colour. The shader works out where the cloth is while the canopy opens, fills and breathes.
function canopyGeometry(small: boolean) {
  const per = small ? 2 : 4;
  const around = GORES * per;
  const rows: number[] = [];
  for (let i = 0; i <= 18; i += 1) rows.push(i / 18);
  const band = 4;
  const place: number[] = [];
  const colour: number[] = [];
  const index: number[] = [];
  const c = new THREE.Color();
  const patch = (levels: number[], paintAt: (gore: number, v: number) => THREE.Color) => {
    for (let r = 0; r < levels.length - 1; r += 1) {
      for (let g = 0; g < GORES; g += 1) {
        // Each gore has its own corners, so that the colours meet in a sharp seam.
        c.copy(paintAt(g, (levels[r] + levels[r + 1]) / 2));
        const base = place.length / 3;
        for (const v of [levels[r], levels[r + 1]]) for (let k = 0; k <= per; k += 1) { place.push(((g * per + k) / around) * Math.PI * 2, v, k / per); colour.push(c.r, c.g, c.b); }
        for (let k = 0; k < per; k += 1) index.push(base + k, base + per + 1 + k, base + k + 1, base + k + 1, base + per + 1 + k, base + per + 2 + k);
      }
    }
  };
  patch(rows, (g, v) => {
    if (v < 0.12) return WHITE;
    if (v < 0.4) return RINGS[0][g] ? ORANGE : WHITE;
    if (v < 0.66) return RINGS[1][g] ? ORANGE : WHITE;
    if (v < 0.93) return RINGS[2][g] ? ORANGE : WHITE;
    return ORANGE;
  });
  patch(Array.from({ length: band + 1 }, (_, i) => 1.0001 + (i / band) * 0.9999), (g) => (g % 40 < 20 ? ORANGE : WHITE));
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(place, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colour, 3));
  geometry.setIndex(index);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, -REACH), NOMINAL);
  return geometry;
}

const SHAPE = /* glsl */ `
  uniform float uFill;
  uniform float uOut;
  uniform float uTime;
  // Where a bit of cloth is. The axis runs along -z, away from the capsule.
  vec3 cloth(float angle, float v, float edge) {
    float open = clamp(uFill, 0.0, 1.2);
    float bulge = sin(edge * 3.14159265);
    // The canopy never sits still: the hem beats in and out, now on one side, now on the other.
    float beat = (sin(angle * 2.0 + uTime * 5.3) * 0.022 + sin(angle * 3.0 - uTime * 7.9) * 0.016 + sin(uTime * 9.1) * 0.012) * smoothstep(0.7, 1.0, open);
    float crumple = (1.0 - smoothstep(0.35, 0.95, open)) * (0.30 * sin(angle * 5.0 + uTime * 11.0) + 0.24 * sin(angle * 13.0 - uTime * 17.0));
    float far = mix(${(REACH * 0.3).toFixed(2)}, ${REACH.toFixed(2)}, uOut);
    float r; float z;
    float top = ${(BAND + GAP).toFixed(3)};
    if (v <= 1.0) {
      float s = mix(${(VENT / HEM).toFixed(4)}, 1.0, v);
      float round = sin(s * 1.12) / sin(1.12);
      r = ${HEM.toFixed(3)} * mix(s * 0.09, round * open, smoothstep(0.0, 0.5, open)) * (1.0 + (beat + crumple * 0.5) * s) + bulge * 0.10 * s * open;
      z = far + top + ${DOME.toFixed(3)} * (cos(s * 1.12) - cos(1.12)) / (1.0 - cos(1.12)) * mix(2.1, 1.0, smoothstep(0.2, 1.0, open)) + bulge * 0.16 * open;
    } else {
      float k = v - 1.0;
      r = ${HEM.toFixed(3)} * mix(0.08, open, smoothstep(0.0, 0.5, open)) * mix(1.0, ${TAPER.toFixed(3)}, k) * (1.0 + beat * (1.0 + 0.6 * k) + crumple * 0.5) + bulge * 0.13 * open;
      z = far + ${BAND.toFixed(3)} * (1.0 - k);
    }
    return vec3(cos(angle) * r, sin(angle) * r, -z);
  }
`;

export function Parachute({ fill, out, sun, sunlight, small }: { fill: Signal; out: Signal; sun: THREE.Vector3; sunlight: THREE.Color; small: boolean }) {
  const group = useRef<THREE.Group>(null);
  const uniforms = useMemo(() => ({ uFill: { value: 0 }, uOut: { value: 0 }, uTime: { value: 0 }, uSunView: { value: new THREE.Vector3() }, uSunColour: { value: new THREE.Color() } }), []);
  const canopy = useMemo(() => canopyGeometry(small), [small]);
  const fabric = useMemo(() => {
    const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82, side: THREE.DoubleSide });
    const depth = new THREE.MeshDepthMaterial({ side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', `#include <common>\n${SHAPE}`)
        .replace('#include <beginnormal_vertex>', /* glsl */ `
          float ea = 0.012; float ev = 0.02;
          vec3 c0 = cloth(position.x, position.y, position.z);
          float vb = position.y <= 1.0 ? min(position.y + ev, 1.0) : min(position.y + ev, 2.0);
          float va = position.y <= 1.0 ? max(position.y - ev, 0.0) : max(position.y - ev, 1.0001);
          vec3 du = cloth(position.x + ea, position.y, position.z + ea * ${(GORES / (Math.PI * 2)).toFixed(3)}) - cloth(position.x - ea, position.y, position.z - ea * ${(GORES / (Math.PI * 2)).toFixed(3)});
          vec3 dv = cloth(position.x, vb, position.z) - cloth(position.x, va, position.z);
          vec3 objectNormal = normalize(cross(dv, du) + vec3(0.0, 0.0, 1e-6));
          #ifdef USE_TANGENT
            vec3 objectTangent = vec3(1.0, 0.0, 0.0);
          #endif`)
        .replace('#include <begin_vertex>', 'vec3 transformed = c0;');
      shader.fragmentShader = shader.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uSunView;\nuniform vec3 uSunColour;')
        // Thin nylon glows when the Sun stands behind it.
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += diffuseColor.rgb * diffuseColor.rgb * uSunColour * max(dot(-normal, uSunView), 0.0) * 0.40;');
    };
    depth.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader.replace('#include <common>', `#include <common>\n${SHAPE}`).replace('#include <begin_vertex>', 'vec3 transformed = cloth(position.x, position.y, position.z);');
    };
    return { material, depth };
  }, [uniforms]);
  const cords = useMemo(() => {
    const place: number[] = [];
    for (let i = 0; i < GORES; i += 1) { const a = (i / GORES) * Math.PI * 2; place.push(a, 2, 0, a, 9, 0); place.push(a, 0, 0, a, 0.0001, 0); }
    // Three straps from the capsule to where the lines meet.
    for (let i = 0; i < 3; i += 1) { const a = (i / 3) * Math.PI * 2 + 0.5; place.push(a, 10, 0, a, 9, 0); }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(place, 3));
    geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, -REACH / 2), REACH);
    const material = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, uniforms: { ...uniforms, uTint: { value: new THREE.Color(0.86, 0.8, 0.7) } },
      vertexShader: `${SHAPE}
        void main() {
          vec3 p;
          if (position.y > 9.5) p = vec3(cos(position.x), sin(position.x), 0.0) * vec3(0.72, 0.72, 0.0);
          else if (position.y > 8.5) p = vec3(0.0, 0.0, -${RISER.toFixed(2)} * smoothstep(0.0, 0.3, uOut));
          else p = cloth(position.x, position.y, position.z);
          gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
        }`,
      fragmentShader: `uniform vec3 uTint; uniform vec3 uSunColour;
        void main() {
          gl_FragColor = vec4(uTint * (0.16 + uSunColour * 0.13), 0.62);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    });
    return { geometry, material };
  }, [uniforms]);
  useFrame(({ clock, camera }) => {
    uniforms.uFill.value = fill.current;
    uniforms.uOut.value = out.current;
    uniforms.uTime.value = clock.getElapsedTime();
    uniforms.uSunView.value.copy(sun).transformDirection(camera.matrixWorldInverse);
    uniforms.uSunColour.value.copy(sunlight);
    if (group.current) group.current.visible = out.current > 0.001;
  });
  return (
    <group ref={group}>
      <mesh geometry={canopy} material={fabric.material} customDepthMaterial={fabric.depth} frustumCulled={false} castShadow />
      <lineSegments geometry={cords.geometry} material={cords.material} frustumCulled={false} />
    </group>
  );
}
