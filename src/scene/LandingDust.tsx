import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { NOISE_GLSL } from './glsl';
import { PUFF_COLUMNS, PUFF_ROWS, createPuffSheet } from './smokePuffs';
import type { Signal } from './entryVehicle';
import type { MarsLight } from './MarsSky';

// Dust driven off the ground by the engines.
//
// In air this thin nothing holds the exhaust back: it hits the ground, turns and races outward as a
// flat sheet, faster than any storm, exactly as in the films of Curiosity's and Perseverance's
// landings. Behind the sheet, billows rise and hang, lit by the Sun, and drift off with the wind
// once the engines stop.
//
// MODELLED: the speeds and the amount are set by eye against those films.

const BILLOWS = 240;
const BILLOWS_SMALL = 90;

const sheetVertex = /* glsl */ `
  attribute vec2 aPolar;
  varying vec2 vPolar; varying vec3 vView;
  void main() {
    vPolar = aPolar;
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vView = -mv.xyz;
    gl_Position = projectionMatrix * mv;
  }
`;
const sheetFragment = /* glsl */ `
  varying vec2 vPolar; varying vec3 vView;
  uniform float uBlow; uniform float uRun; uniform float uReach; uniform vec3 uLit; uniform float uLayer;
  ${NOISE_GLSL}
  void main() {
    float r = vPolar.x; float a = vPolar.y;
    vec2 d = vec2(cos(a), sin(a));
    // Streaks: stretched along the flow, racing outward.
    // The jets of eight engines meet and push each other about, so the streaks wander.
    a += (vnoise(vec3(d * 2.3, r * 0.05 - uRun * 0.35)) - 0.5) * 0.55 * smoothstep(2.0, 26.0, r);
    d = vec2(cos(a), sin(a));
    float s1 = vnoise(vec3(d * 7.0 + uLayer * 3.1, r * 0.16 - uRun * 2.6));
    float s2 = vnoise(vec3(d * 19.0 - uLayer, r * 0.34 - uRun * 4.6));
    float s3 = vnoise(vec3(d * 46.0 + uLayer * 5.0, r * 0.8 - uRun * 7.8));
    // Close in there is no room for fine streaks: they would all meet in one point like spokes.
    float room2 = smoothstep(3.0, 9.0, r);
    float room3 = smoothstep(9.0, 20.0, r);
    float streak = 0.5 + (s1 - 0.5) * 0.62 * smoothstep(0.5, 5.0, r) + (s2 - 0.5) * 0.36 * room2 + (s3 - 0.5) * 0.2 * room3;
    float gust = vnoise(vec3(d * 1.6 + 4.0, r * 0.07 - uRun * 0.9));
    float body = smoothstep(0.30 + 0.14 * uLayer, 0.86, streak + 0.10 * uBlow + (gust - 0.5) * 0.36);
    float near = smoothstep(0.4, 6.5, r);
    float far = 1.0 - smoothstep(uReach * 0.35, uReach, r);
    float alpha = body * near * far * uBlow * (0.78 - 0.26 * uLayer);
    // Never let the sheet end in a hard line right in front of the lens.
    alpha *= smoothstep(1.2, 6.0, length(vView));
    gl_FragColor = vec4(uLit * (0.86 + 0.24 * s2), alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

const puffVertex = /* glsl */ `
  attribute vec4 aPlace; // x, y, z, size
  attribute vec4 aLook;  // which billow, turn, how solid, age
  varying vec2 vUv; varying vec2 vAt; varying float vSolid; varying float vTurn; varying float vAge; varying vec3 vSunView;
  uniform vec3 uSunWorld;
  void main() {
    float c = cos(aLook.y); float s = sin(aLook.y);
    vec2 q = position.xy;
    vec2 cell = vec2(mod(aLook.x, ${PUFF_COLUMNS}.0), floor(aLook.x / ${PUFF_COLUMNS}.0));
    vUv = (q * 0.5 + 0.5 + cell) / vec2(${PUFF_COLUMNS}.0, ${PUFF_ROWS}.0);
    vAt = q; vTurn = aLook.y; vSolid = aLook.z; vAge = aLook.w;
    vec4 mv = viewMatrix * vec4(aPlace.xyz, 1.0);
    vec2 turned = vec2(q.x * c - q.y * s, q.x * s + q.y * c);
    mv.xy += turned * vec2(1.0, 0.72) * aPlace.w;
    // Fade what would swallow the camera.
    vSolid *= smoothstep(0.35, 1.5, -mv.z / aPlace.w);
    vSunView = normalize((viewMatrix * vec4(uSunWorld, 0.0)).xyz);
    gl_Position = projectionMatrix * mv;
  }
`;
const puffFragment = /* glsl */ `
  uniform sampler2D uSheet; uniform vec3 uSunColour; uniform vec3 uSkyColour;
  varying vec2 vUv; varying vec2 vAt; varying float vSolid; varying float vTurn; varying float vAge; varying vec3 vSunView;
  void main() {
    // Fine dust makes soft clouds, unlike the steam this sheet was made for: use its blurred copies,
    // more so the older the cloud, and let it thin out toward its rim.
    vec4 p = texture2D(uSheet, vUv, 2.4 + 1.6 * vAge);
    float ball = 1.0 - smoothstep(0.12, 0.96, length(vAt));
    float alpha = vSolid * ball * (0.25 + 0.75 * p.a) * smoothstep(0.02, 0.5, p.a);
    if (!(alpha > 0.004)) discard;
    vec2 n = (p.rg * 2.0 - 1.0) * 0.6 + vAt * 0.55;
    float c = cos(vTurn); float s = sin(vTurn);
    vec3 normal = vec3(n.x * c - n.y * s, n.x * s + n.y * c, 0.0);
    normal.z = sqrt(max(1.0 - dot(normal.xy, normal.xy), 0.0));
    float lit = max(dot(normal, vSunView) * 0.5 + 0.5, 0.0);
    // Backlit dust glows at its thin edges.
    float through = max(-vSunView.z, 0.0) * (1.0 - p.a) * 0.9;
    vec3 dust = vec3(0.330, 0.196, 0.101);
    float open = 0.62 + 0.38 * p.b;
    vec3 colour = dust * (uSunColour * (lit * open + through) + uSkyColour * open) * 0.3183;
    gl_FragColor = vec4(colour, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

interface Billow { x: number; y: number; z: number; vx: number; vy: number; vz: number; age: number; life: number; size: number; turn: number; spin: number; kind: number; solid: number }

export function LandingDust({ origin, height, strength, light, small }: { origin: THREE.Vector3; height: (x: number, z: number) => number; strength: Signal; light: MarsLight; small: boolean }) {
  const gl = useThree((state) => state.gl);
  const [sheet, setSheet] = useState<THREE.Texture | null>(null);
  useEffect(() => {
    const made = createPuffSheet(gl, small ? 128 : 256);
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSheet(made.texture);
    return () => { setSheet(null); made.dispose(); };
  }, [gl, small]);
  const count = small ? BILLOWS_SMALL : BILLOWS;
  const run = useRef(0);
  const blow = useRef(0);
  const owed = useRef(0);
  const next = useRef(0);
  const seed = useRef(7331);
  const laid = useRef('');

  const flat = useMemo(() => {
    // Two thin sheets of rings that follow the ground.
    const rings = small ? 26 : 44;
    const around = small ? 72 : 128;
    const make = () => {
      const g = new THREE.BufferGeometry();
      const polar = new Float32Array((rings + 1) * (around + 1) * 2);
      const index: number[] = [];
      for (let i = 0; i <= rings; i += 1) for (let j = 0; j <= around; j += 1) {
        const k = i * (around + 1) + j;
        polar[k * 2] = 0.8 + Math.pow(i / rings, 1.7) * 78;
        polar[k * 2 + 1] = (j / around) * Math.PI * 2;
        if (i && j) index.push(k - around - 2, k - 1, k, k - around - 2, k, k - around - 1);
      }
      g.setAttribute('aPolar', new THREE.BufferAttribute(polar, 2));
      g.setAttribute('position', new THREE.BufferAttribute(new Float32Array((polar.length / 2) * 3), 3));
      g.setIndex(index);
      return g;
    };
    const material = (layer: number) => new THREE.ShaderMaterial({ vertexShader: sheetVertex, fragmentShader: sheetFragment, transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uBlow: { value: 0 }, uRun: { value: 0 }, uReach: { value: 60 }, uLit: { value: new THREE.Color() }, uLayer: { value: layer } } });
    return [0, 1].map((layer) => ({ geometry: make(), material: material(layer), layer }));
  }, [small]);

  const puffs = useMemo(() => {
    const geometry = new THREE.InstancedBufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    geometry.setIndex([0, 1, 2, 0, 2, 3]);
    const place = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    const look = new THREE.InstancedBufferAttribute(new Float32Array(count * 4), 4);
    place.setUsage(THREE.DynamicDrawUsage);
    look.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('aPlace', place);
    geometry.setAttribute('aLook', look);
    geometry.instanceCount = 0;
    const material = new THREE.ShaderMaterial({ vertexShader: puffVertex, fragmentShader: puffFragment, transparent: true, depthWrite: false, uniforms: { uSheet: { value: null as THREE.Texture | null }, uSunWorld: { value: light.sunDirection.clone() }, uSunColour: { value: new THREE.Color() }, uSkyColour: { value: new THREE.Color() } } });
    const list: Billow[] = Array.from({ length: count }, () => ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, age: 9, life: 1, size: 1, turn: 0, spin: 0, kind: 0, solid: 0 }));
    const order = list.map((_, i) => i);
    const depth = new Float32Array(count);
    return { geometry, material, list, order, depth, place, look };
  }, [count, light]);

  useFrame(({ camera }, raw) => {
    const delta = Math.min(raw, 0.06);
    const random = () => { seed.current = (seed.current * 16807) % 2147483647; return (seed.current - 1) / 2147483646; };
    // Lay the sheets over the ground wherever the lander comes down.
    const spot = `${origin.x.toFixed(1)}:${origin.z.toFixed(1)}`;
    if (laid.current !== spot && strength.current > 0) {
      laid.current = spot;
      for (const { geometry, layer } of flat) {
        const polar = geometry.getAttribute('aPolar');
        const position = geometry.getAttribute('position') as THREE.BufferAttribute;
        for (let i = 0; i < polar.count; i += 1) {
          const r = polar.getX(i);
          const a = polar.getY(i);
          const x = origin.x + Math.cos(a) * r;
          const z = origin.z + Math.sin(a) * r;
          position.setXYZ(i, x, height(x, z) + 0.10 + layer * 0.42 + r * (0.012 + layer * 0.02), z);
        }
        position.needsUpdate = true;
      }
    }
    const s = strength.current;
    blow.current = THREE.MathUtils.damp(blow.current, s, s > blow.current ? 7 : 1.9, delta);
    run.current += delta * (2.2 + 5 * blow.current);
    const dust = [0.33, 0.196, 0.101];
    const lit = light.sun.toArray().map((v, k) => (dust[k] * (v * Math.max(light.sunDirection.y, 0.1) * 0.9 + light.sky.toArray()[k])) / Math.PI);
    for (const { material } of flat) {
      material.uniforms.uBlow.value = Math.min(1, blow.current * 1.35);
      material.uniforms.uRun.value = run.current;
      material.uniforms.uReach.value = 22 + 54 * Math.min(1, blow.current * 1.4);
      (material.uniforms.uLit.value as THREE.Color).setRGB(lit[0], lit[1], lit[2]);
    }
    puffs.material.uniforms.uSheet.value = sheet;
    puffs.material.uniforms.uSunColour.value.copy(light.sun);
    puffs.material.uniforms.uSkyColour.value.copy(light.sky);

    // New billows are born where the sheet lifts off, a few metres out.
    owed.current += delta * s * (small ? 32 : 84);
    while (owed.current >= 1) {
      owed.current -= 1;
      const b = puffs.list[next.current];
      next.current = (next.current + 1) % count;
      const a = random() * Math.PI * 2;
      const r = 3.4 + random() * 9;
      const speed = (6 + random() * 11) * (0.55 + 0.6 * s);
      b.x = origin.x + Math.cos(a) * r;
      b.z = origin.z + Math.sin(a) * r;
      b.y = height(b.x, b.z) + 0.25;
      b.vx = Math.cos(a) * speed; b.vz = Math.sin(a) * speed; b.vy = 0.5 + random() * 1.5 * s;
      b.age = 0; b.life = 6.5 + random() * 6; b.size = 1.0 + random() * 1.4; b.turn = random() * 6.28; b.spin = (random() - 0.5) * 0.5; b.kind = Math.floor(random() * PUFF_COLUMNS * PUFF_ROWS); b.solid = 0.16 + random() * 0.26;
    }
    let alive = 0;
    if (!sheet) { puffs.geometry.instanceCount = 0; return; }
    for (let i = 0; i < count; i += 1) {
      const b = puffs.list[i];
      b.age += delta;
      if (b.age >= b.life) { puffs.depth[i] = -1; continue; }
      const drag = Math.exp(-0.62 * delta);
      b.vx = b.vx * drag + 0.55 * delta; // a light wind from the west
      b.vz *= drag;
      b.vy = b.vy * Math.exp(-0.7 * delta) - 0.05 * delta;
      b.x += b.vx * delta; b.z += b.vz * delta; b.y += b.vy * delta;
      b.size += delta * (0.55 + Math.hypot(b.vx, b.vz) * 0.16);
      b.turn += b.spin * delta;
      const floor = height(b.x, b.z) + b.size * 0.34;
      if (b.y < floor) b.y += (floor - b.y) * Math.min(1, delta * 6);
      const dx = b.x - camera.position.x;
      const dy = b.y - camera.position.y;
      const dz = b.z - camera.position.z;
      puffs.depth[i] = dx * dx + dy * dy + dz * dz;
      alive += 1;
    }
    puffs.order.sort((a, b) => puffs.depth[b] - puffs.depth[a]);
    for (let n = 0; n < alive; n += 1) {
      const b = puffs.list[puffs.order[n]];
      const f = b.age / b.life;
      puffs.place.setXYZW(n, b.x, b.y, b.z, b.size);
      puffs.look.setXYZW(n, b.kind, b.turn, b.solid * Math.min(1, b.age * 3.2) * Math.pow(1 - f, 1.5), f);
    }
    puffs.geometry.instanceCount = alive;
    puffs.place.needsUpdate = true;
    puffs.look.needsUpdate = true;
  });

  return (
    <group>
      {flat.map(({ geometry, material, layer }) => <mesh key={layer} geometry={geometry} material={material} frustumCulled={false} renderOrder={30 + layer} />)}
      <mesh geometry={puffs.geometry} material={puffs.material} frustumCulled={false} renderOrder={34} />
    </group>
  );
}
