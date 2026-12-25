import { useEffect, useMemo } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import type { Signal } from './entryVehicle';
import { LAUNCH_STORY } from '../mission/launch';
import type { FlightState } from './LaunchVehicle';
import { DECK_Y } from './launchLayout';
import { PUFF_COLUMNS, PUFF_ROWS, createPuffSheet } from './smokePuffs';

// Steam, exhaust and vapour: thousands of billows that always face the camera. Each one is lit by
// the sun, less so when other billows stand in the way, by the sky, and by the engines nearby.

// Camera-facing quads rather than GL points, so puff size is not capped by the GPU's point size limit.
const smokeVertex = /* glsl */ `
  attribute vec3 aOffset;
  attribute float aSize;
  attribute float aAlpha;
  attribute float aHeat;
  attribute vec2 aLook; // share of the sun that gets here, and how far the billow has worn away
  uniform vec4 uFire; // where the engines are, and how strong
  varying float vAlpha;
  varying float vHeat;
  varying float vFire;
  varying vec2 vUv;
  varying vec2 vTurn;
  varying vec2 vLook;
  void main() {
    float id = float(gl_InstanceID);
    float turn = id * 2.4;
    vTurn = vec2(cos(turn), sin(turn));
    vec4 mv = modelViewMatrix * vec4(aOffset, 1.0);
    mv.xy += vec2(position.x * vTurn.x - position.y * vTurn.y, position.x * vTurn.y + position.y * vTurn.x) * aSize;
    gl_Position = aAlpha < 0.003 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * mv;
    vAlpha = aAlpha;
    vHeat = aHeat;
    vLook = aLook;
    vec3 toFire = aOffset - uFire.xyz;
    vFire = uFire.w / (1.0 + dot(toFire, toFire) / 1500.0);
    vec2 tile = vec2(mod(id, ${PUFF_COLUMNS}.0), mod(floor(id / ${PUFF_COLUMNS}.0), ${PUFF_ROWS}.0));
    vUv = (tile + 0.5 + position.xy * 0.985) / vec2(${PUFF_COLUMNS}.0, ${PUFF_ROWS}.0);
  }
`;
const smokeFragment = /* glsl */ `
  uniform sampler2D uPuffs;
  uniform vec3 uSunView;
  uniform vec3 uUpView;
  uniform vec3 uSunLight;
  uniform vec3 uSkyLight;
  varying float vAlpha;
  varying float vHeat;
  varying float vFire;
  varying vec2 vUv;
  varying vec2 vTurn;
  varying vec2 vLook;
  void main() {
    vec4 puff = texture2D(uPuffs, vUv);
    // An old billow wears away from its thin edges inward.
    float body = smoothstep(vLook.y, vLook.y + 0.5, puff.a) * vAlpha;
    if (body < 0.004) discard;
    vec2 flat2 = puff.rg * 2.0 - 1.0;
    vec3 n = vec3(flat2.x * vTurn.x - flat2.y * vTurn.y, flat2.x * vTurn.y + flat2.y * vTurn.x, sqrt(max(1.0 - dot(flat2, flat2), 0.0)));
    float facing = clamp(dot(n, uSunView) * 0.62 + 0.38, 0.0, 1.0);
    float up = dot(n, uUpView) * 0.5 + 0.5;
    // Sunlight straight on, and the light that has bounced about inside the cloud.
    float straight = facing * facing * vLook.x;
    float inside = 0.16 + 0.42 * vLook.x;
    float edge = 1.0 - puff.a;
    float behind = pow(max(-uSunView.z, 0.0), 3.0) * edge * vLook.x;
    vec3 sky = mix(uSkyLight, vec3(dot(uSkyLight, vec3(0.3, 0.5, 0.2))), 0.5);
    float crease = 0.5 + 0.62 * puff.b;
    vec3 light = uSunLight * (straight * 0.235 * crease + inside * 0.10 + behind * 0.2) + sky * (0.20 + 0.30 * up) * crease;
    vec3 colour = light * vec3(0.90, 0.885, 0.86);
    colour += vec3(1.0, 0.47, 0.15) * vFire * (0.25 + 0.9 * puff.b);
    colour = mix(colour, vec3(1.0, 0.56, 0.22) * (0.35 + 1.5 * puff.b), vHeat);
    gl_FragColor = vec4(colour, body);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// How much sun reaches a billow: the smoke near the pad is counted into coarse boxes, and each
// billow looks toward the sun through them.
const BOX = 34; // metres
const ACROSS = 26;
const LAYERS = 10;

const GROUND = 0; // steam and exhaust rolling out of the flame trench
const TRAIL = 1; // the column left behind the boosters
const VENT = 2; // cold oxygen vapour drifting off the tanks before launch

// Smoke lives in the site's frame, so the trail stays where it was laid while the rocket climbs.
// `turn` is the pad's turn against the flight: the trench points along the pad's own z axis.
export function LaunchSmoke({ nozzle, down, flight, altitude, story, small, turn, sun, sunLight, skyLight }: {
  nozzle: THREE.Vector3; down: THREE.Vector3; flight: FlightState; altitude: Signal; story: Signal; small: boolean;
  turn: number; sun: THREE.Vector3; sunLight: THREE.Color; skyLight: THREE.Color;
}) {
  const gl = useThree((r3f) => r3f.gl);
  const max = small ? 620 : 1700;
  const state = useMemo(() => ({
    pos: new Float32Array(max * 3),
    vel: new Float32Array(max * 3),
    age: new Float32Array(max).fill(1),
    life: new Float32Array(max).fill(1),
    grow: new Float32Array(max),
    scale: new Float32Array(max),
    kind: new Uint8Array(max),
    sunny: new Float32Array(max).fill(1),
    boxes: new Float32Array(ACROSS * LAYERS * ACROSS),
    next: 0,
    carry: 0,
    groundCarry: 0,
    ventCarry: 0,
    last: new THREE.Vector3(),
    hasLast: false,
    lastStory: 0,
  }), [max]);
  const geometry = useMemo(() => {
    const quad = new THREE.PlaneGeometry(1, 1);
    const g = new THREE.InstancedBufferGeometry();
    g.index = quad.index;
    g.setAttribute('position', quad.getAttribute('position'));
    g.setAttribute('aOffset', new THREE.InstancedBufferAttribute(state.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.InstancedBufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.InstancedBufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aHeat', new THREE.InstancedBufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aLook', new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2).setUsage(THREE.DynamicDrawUsage));
    g.instanceCount = max;
    return g;
  }, [state, max]);
  const sheet = useMemo(() => createPuffSheet(gl, small ? 128 : 256), [gl, small]);
  useEffect(() => () => sheet.dispose(), [sheet]);
  const material = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: smokeVertex,
    fragmentShader: smokeFragment,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uPuffs: { value: sheet.texture }, uSunView: { value: new THREE.Vector3() }, uUpView: { value: new THREE.Vector3(0, 1, 0) }, uFire: { value: new THREE.Vector4() },
      uSunLight: { value: sunLight.clone() }, uSkyLight: { value: skyLight.clone() },
    },
  }), [sheet, sunLight, skyLight]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);

  useFrame(({ camera }, rawDelta) => {
    const delta = Math.min(rawDelta, 0.05);
    const s = state;
    const alt = altitude.current;
    const thrust = Math.max(flight.boosters, flight.core * 0.22);
    const lifted = flight.boosters > 0.05;
    const c = Math.cos(turn);
    const n = Math.sin(turn);
    // Positions and speeds are given in the pad's own axes and turned into the site's frame.
    const spawn = (kind: number, px: number, py: number, pz: number, vx: number, vy: number, vz: number, life: number, grow: number, scale: number, turned: boolean) => {
      const i = s.next;
      s.next = (s.next + 1) % max;
      s.pos[i * 3] = turned ? px * c + pz * n : px; s.pos[i * 3 + 1] = py; s.pos[i * 3 + 2] = turned ? pz * c - px * n : pz;
      s.vel[i * 3] = turned ? vx * c + vz * n : vx; s.vel[i * 3 + 1] = vy; s.vel[i * 3 + 2] = turned ? vz * c - vx * n : vz;
      s.age[i] = 0; s.life[i] = life; s.grow[i] = grow; s.scale[i] = scale; s.kind[i] = kind; s.sunny[i] = -1;
    };
    // A jump in story time (a restart, or the reduced-motion stills) clears what was there.
    if (Math.abs(story.current - s.lastStory) > 1.5) { s.age.fill(1); s.hasLast = false; s.carry = 0; }
    s.lastStory = story.current;

    if (story.current < LAUNCH_STORY.liftoff && story.current > 0.01) {
      // Boil-off drifting from the tank vents while the rocket waits.
      s.ventCarry += (small ? 6 : 14) * delta;
      while (s.ventCarry >= 1) {
        s.ventCarry -= 1;
        const high = Math.random() < 0.5;
        spawn(VENT, 4.4, DECK_Y + (high ? 63 : 21) + Math.random() * 2, (Math.random() - 0.5) * 2,
          2.5 + Math.random() * 2.5, -0.9 + Math.random() * 0.8, 1.2 + Math.random(), 3.4 + Math.random() * 2.6, 1.7, 1, true);
      }
    }
    if (thrust < 0.02) {
      s.hasLast = false; s.carry = 0;
    } else {
      // Exhaust and deluge steam pour out of both ends of the flame trench, then billow up.
      if (alt < 260) {
        s.groundCarry += (small ? 105 : 270) * thrust * delta * (1 - alt / 260);
        const count = Math.min(small ? 30 : 60, Math.floor(s.groundCarry));
        s.groundCarry -= count;
        for (let k = 0; k < count; k += 1) {
          const trench = !lifted || Math.random() < 0.9;
          const end = Math.random() < 0.5 ? 1 : -1;
          if (trench) {
            const speed = (46 + Math.random() * 70) * (lifted ? 1 : 0.45);
            spawn(GROUND, (Math.random() - 0.5) * 14, 15 + Math.random() * 5, end * (20 + Math.random() * 40),
              (Math.random() - 0.5) * 26 + 3, 4 + Math.random() * 17, end * speed, 5 + Math.random() * 4.5, 2.3 + Math.random() * 2, 0.8 + Math.random() * 0.4, true);
          } else {
            const a = Math.random() * Math.PI * 2;
            const speed = 16 + Math.random() * 40;
            spawn(GROUND, Math.cos(a) * 18, DECK_Y - 5 + Math.random() * 7, Math.sin(a) * 18,
              Math.cos(a) * speed + 3, 1.5 + Math.random() * 7, Math.sin(a) * speed, 4 + Math.random() * 3.5, 2.2 + Math.random() * 1.6, 0.7, true);
          }
        }
      }
      // Trail: spaced along the path; puffs get wider and fade higher up. Only the solid
      // boosters leave one — hydrogen engines burn almost clear.
      if (s.hasLast && flight.boosters > 0.05 && alt > 2) {
        const step = (small ? 4.6 : 2.6) + alt * (small ? 0.009 : 0.0055);
        const gap = s.last.distanceTo(nozzle) + s.carry;
        let count = Math.floor(gap / step);
        s.carry = gap - count * step;
        count = Math.min(count, 40);
        const spread = 2.4 + alt * 0.004;
        const scale = (1 + alt * 0.0018) * Math.exp(-alt / 26000);
        for (let j = 0; j < count; j += 1) {
          const t = (j + 1) / (count + 1);
          spawn(TRAIL,
            THREE.MathUtils.lerp(s.last.x, nozzle.x, t) + (Math.random() - 0.5) * spread,
            THREE.MathUtils.lerp(s.last.y, nozzle.y, t) + (Math.random() - 0.5) * spread,
            THREE.MathUtils.lerp(s.last.z, nozzle.z, t) + (Math.random() - 0.5) * spread,
            down.x * 9 + (Math.random() - 0.5) * 5, down.y * 9 + (Math.random() - 0.5) * 5, down.z * 9 + (Math.random() - 0.5) * 5,
            6 + Math.random() * 3.5, 1.2 + Math.random() * 0.7, scale, false);
        }
      }
      s.last.copy(nozzle);
      s.hasLast = true;
    }
    const sizeArr = (geometry.getAttribute('aSize') as THREE.BufferAttribute).array as Float32Array;
    const alphaArr = (geometry.getAttribute('aAlpha') as THREE.BufferAttribute).array as Float32Array;
    const heatArr = (geometry.getAttribute('aHeat') as THREE.BufferAttribute).array as Float32Array;
    const lookArr = (geometry.getAttribute('aLook') as THREE.BufferAttribute).array as Float32Array;
    const hot = flight.boosters > 0.3 ? 1 : 0.1;
    const boxes = s.boxes.fill(0);
    const box = (x: number, y: number, z: number) => {
      const i = Math.floor(x / BOX + ACROSS / 2);
      const j = Math.floor(y / BOX);
      const k = Math.floor(z / BOX + ACROSS / 2);
      return i < 0 || k < 0 || j < 0 || i >= ACROSS || k >= ACROSS || j >= LAYERS ? -1 : i + ACROSS * (j + LAYERS * k);
    };
    for (let i = 0; i < max; i += 1) {
      if (s.age[i] >= 1) { alphaArr[i] = 0; sizeArr[i] = 0; continue; }
      const kind = s.kind[i];
      s.age[i] = Math.min(1, s.age[i] + delta / s.life[i]);
      const drag = Math.exp(-delta * (kind === GROUND ? 0.85 : 0.5));
      s.vel[i * 3] *= drag; s.vel[i * 3 + 1] *= drag; s.vel[i * 3 + 2] *= drag;
      if (kind === GROUND) s.vel[i * 3 + 1] += delta * 3.6; // warm cloud rises slowly
      s.pos[i * 3] += s.vel[i * 3] * delta;
      s.pos[i * 3 + 1] = Math.max(kind === GROUND ? 6 : 0, s.pos[i * 3 + 1] + s.vel[i * 3 + 1] * delta);
      s.pos[i * 3 + 2] += s.vel[i * 3 + 2] * delta;
      const a = s.age[i];
      const base = kind === GROUND ? 23 * s.scale[i] : kind === TRAIL ? 9.6 * s.scale[i] : 3.2;
      sizeArr[i] = base * (0.8 + a * s.grow[i] * 2.5);
      const full = kind === GROUND ? 0.92 : kind === TRAIL ? 0.74 * Math.min(1, s.scale[i] * 3) : 0.2;
      alphaArr[i] = full * Math.min(1, a * 9) * (1 - THREE.MathUtils.smoothstep(a, 0.45, 1));
      heatArr[i] = kind === VENT ? 0 : Math.max(0, 1 - a * 14) * (kind === GROUND ? 0.7 * hot : 0.7);
      lookArr[i * 2 + 1] = a * 0.42;
      if (kind === GROUND) {
        const at = box(s.pos[i * 3], s.pos[i * 3 + 1], s.pos[i * 3 + 2]);
        if (at >= 0) boxes[at] += alphaArr[i] * Math.min(3, (sizeArr[i] / BOX) ** 2);
      }
    }
    for (let i = 0; i < max; i += 1) {
      if (alphaArr[i] <= 0) continue;
      let sunny = 1;
      if (s.kind[i] === GROUND) {
        let depth = 0;
        for (let k = 1; k <= 4; k += 1) {
          const far = sizeArr[i] * 0.3 + (k - 0.5) * BOX;
          const at = box(s.pos[i * 3] + sun.x * far, s.pos[i * 3 + 1] + sun.y * far, s.pos[i * 3 + 2] + sun.z * far);
          if (at >= 0) depth += boxes[at];
        }
        sunny = Math.exp(-depth * 0.16);
      }
      s.sunny[i] = s.sunny[i] < 0 ? sunny : s.sunny[i] + (sunny - s.sunny[i]) * Math.min(1, delta * 5);
      lookArr[i * 2] = s.sunny[i];
    }
    for (const name of ['aOffset', 'aSize', 'aAlpha', 'aHeat', 'aLook']) (geometry.getAttribute(name) as THREE.BufferAttribute).needsUpdate = true;
    (material.uniforms.uSunView.value as THREE.Vector3).copy(sun).transformDirection(camera.matrixWorldInverse);
    (material.uniforms.uUpView.value as THREE.Vector3).set(0, 1, 0).transformDirection(camera.matrixWorldInverse);
    (material.uniforms.uFire.value as THREE.Vector4).set(nozzle.x + down.x * 24, nozzle.y + down.y * 24, nozzle.z + down.z * 24, flight.boosters * 1.15 + flight.core * 0.1);
  });
  return <mesh geometry={geometry} material={material} frustumCulled={false} renderOrder={2} />;
}
