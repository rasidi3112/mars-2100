import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { solarTexture } from './entryVehicle';
import { Steelwork, paint } from './padKit';

// The machines of the outpost. Conceptual, but each stands on something real: a rigid pressure
// hull like the modules of the space station, solar wings that turn with the Sun, and a small
// reactor under an umbrella of radiators, as NASA drew it for its Kilopower study.
//
// Everything wears the same two things that everything on Mars wears: a coat of dust on whatever
// faces the sky, and more of it near the ground.

type V3 = [number, number, number];

const DUST = `
      float settled = clamp(vPadN.y, 0.0, 1.0) * 0.30 + clamp((0.75 - vPad.y) * 0.55, 0.0, 0.42);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.21, 0.108), settled * (0.35 + 0.95 * fine.r));`;
const dusty = (color: V3, roughness: number, metalness = 0, extra = '', panels?: [number, number]) => paint({ color, roughness, metalness, grime: 0.25, panels, seam: 0.006, extra: extra + DUST });

// Made once, when the first outpost is built.
let paints: Record<'white' | 'metal' | 'dark' | 'orange' | 'foil' | 'grey', THREE.MeshStandardMaterial> | null = null;
const coats = () => {
  paints ??= {
    white: dusty([0.77, 0.76, 0.72], 0.5, 0, '', [0.9, 0.62]),
    metal: dusty([0.46, 0.46, 0.45], 0.36, 0.7),
    dark: dusty([0.09, 0.092, 0.098], 0.5, 0.45),
    orange: dusty([0.60, 0.21, 0.055], 0.55),
    foil: dusty([0.58, 0.36, 0.13], 0.3, 0.85),
    grey: dusty([0.40, 0.42, 0.43], 0.5, 0.2, '', [0.5, 0.5]),
  };
  return paints;
};
const lathe = (points: [number, number][], segments = 48) => new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(Math.max(r, 1e-4), y)), segments);
const along = (axis: 'x' | 'z', geometry: THREE.BufferGeometry) => (axis === 'x' ? geometry.rotateZ(-Math.PI / 2) : geometry.rotateX(Math.PI / 2));
const damp = THREE.MathUtils.damp;

// A lamp or gauge whose brightness follows its state.
function useLamp(color: string, level: number, base = '#1b2226') {
  const material = useMemo(() => new THREE.MeshStandardMaterial({ color: base, roughness: 0.3, metalness: 0.2, emissive: color, emissiveIntensity: 0 }), [base, color]);
  useEffect(() => () => material.dispose(), [material]);
  useFrame((_, delta) => { material.emissive.set(color); material.emissiveIntensity = damp(material.emissiveIntensity, level, 3, delta); });
  return material;
}

// ---------- habitat ----------

function buildHabitat() {
  const hull = along('x', lathe([[0, -2.28], [0.4, -2.24], [0.66, -2.1], [0.97, -1.6], [1.0, -1.52], [1.0, 1.52], [0.97, 1.6], [0.7, 2.02], [0.68, 2.06]], 72));
  hull.translate(0, 1.32, 0);
  const lock = along('x', lathe([[0.68, 2.0], [0.7, 2.05], [0.7, 2.82], [0.66, 2.9], [0, 2.905]], 48));
  lock.translate(0, 1.32, 0);
  const frame = new Steelwork();
  // Six legs under a cradle, each on its own plate.
  for (const x of [-1.35, 0, 1.35]) for (const z of [-0.72, 0.72]) {
    frame.pipe([[x, 0.62, z * 0.9], [x, 0.07, z * 1.25]], 0.05, 10);
    frame.pipe([[x, 0.5, z * 0.92], [x, 0.36, 0]], 0.03, 8);
    frame.add(new THREE.CylinderGeometry(0.2, 0.23, 0.05, 20), x, 0.04, z * 1.25);
  }
  for (const z of [-0.6, 0.6]) frame.beam([-1.75, 0.5, z], [1.75, 0.5, z], 0.09, 0.07);
  for (const x of [-1.52, -0.76, 0, 0.76, 1.52]) frame.add(along('x', new THREE.TorusGeometry(1.012, 0.022, 6, 64).rotateX(Math.PI / 2)), x, 1.32, 0);
  // Rails and steps at the airlock.
  frame.block(2.92, 3.62, 0.5, 0.55, -0.5, 0.5);
  for (const z of [-0.46, 0.46]) { frame.pipe([[2.96, 0.55, z], [2.96, 1.35, z], [3.58, 1.35, z], [3.58, 0.55, z]], 0.018, 6); frame.pipe([[2.96, 0.95, z], [3.58, 0.95, z]], 0.014, 6); frame.pipe([[3.56, 0.52, z], [3.56, 0.02, z]], 0.026, 6); frame.pipe([[2.98, 0.52, z], [2.98, 0.02, z]], 0.026, 6); }
  for (let i = 0; i < 3; i += 1) frame.block(3.64 + i * 0.2, 3.86 + i * 0.2, 0.38 - i * 0.14, 0.41 - i * 0.14, -0.36, 0.36);
  for (const z of [-0.38, 0.38]) frame.beam([3.62, 0.5, z], [4.24, 0.06, z], 0.03, 0.05);
  // Pipes along the roof, a mast, a dish.
  for (const z of [-0.34, -0.26]) frame.pipe([[-1.5, 2.27, z], [1.4, 2.27, z], [1.56, 2.2, z * 1.2]], 0.022, 6);
  frame.pipe([[1.1, 2.24, 0.42], [1.1, 3.25, 0.42]], 0.018, 6);
  frame.pipe([[1.1, 3.2, 0.42], [1.1, 3.46, 0.42]], 0.032, 8);
  frame.pipe([[-1.15, 2.22, 0.36], [-1.15, 2.62, 0.36]], 0.03, 8);
  const door = new Steelwork();
  const rim: V3[] = [];
  for (let i = 0; i <= 40; i += 1) { const t = (i / 40) * Math.PI * 2; const c = Math.sign(Math.cos(t)) * Math.abs(Math.cos(t)) ** 0.5; const s = Math.sign(Math.sin(t)) * Math.abs(Math.sin(t)) ** 0.5; rim.push([2.918, 1.3 + s * 0.46, c * 0.34]); }
  door.pipe(rim, 0.03, 6);
  door.pipe([[2.93, 1.3, 0.12], [2.97, 1.3, 0.12], [2.97, 1.3, 0.28], [2.93, 1.3, 0.28]], 0.016, 6);
  // Radiators lie along the shoulders of the roof, a hand's breadth off the hull.
  const panels = new Steelwork();
  for (const side of [-1, 1]) for (let i = 0; i < 4; i += 1) {
    const a = side * 0.82;
    panels.add(new THREE.BoxGeometry(0.68, 0.028, 0.56), -1.14 + i * 0.76, 1.32 + Math.cos(a) * 1.075, Math.sin(a) * 1.075, new THREE.Matrix4().makeRotationX(a));
  }
  const dish = lathe([[0, 0.02], [0.14, 0.03], [0.28, 0.07], [0.4, 0.125]], 30);
  dish.rotateX(-0.85).translate(-1.15, 2.66, 0.36);
  const windows: THREE.BufferGeometry[] = [];
  const rims = new Steelwork();
  for (const x of [-0.95, -0.1, 0.75]) {
    // A round window sits in the curved hull, a little above the middle.
    const a = 0.32;
    const at: V3 = [x, 1.32 + Math.sin(a) * 1.0, Math.cos(a) * 1.0];
    const turn = new THREE.Matrix4().makeRotationX(-a);
    windows.push(new THREE.CircleGeometry(0.17, 28).applyMatrix4(turn).translate(at[0], at[1] + 0.004, at[2] + 0.012));
    rims.add(new THREE.TorusGeometry(0.18, 0.028, 8, 32), ...at, turn);
  }
  return { hull, lock, frame: frame.build(), door: door.build(), panels: panels.build(), dish, windows, rims: rims.build() };
}

export function HabitatModel({ lit, level, shelter }: { lit: boolean; level: number; shelter: boolean }) {
  const parts = useMemo(buildHabitat, []);
  const coat = coats();
  const skin = useMemo(() => dusty([0.79, 0.78, 0.74], 0.55, 0, `
      float ang = atan(vPad.z, vPad.y - 1.32) / 6.2831853 + 0.5;
      float rib = (0.5 - abs(fract(ang * 14.0) - 0.5)) * 6.2831853 / 14.0;
      float hoop = (0.5 - abs(fract(vPad.x / 0.76) - 0.5)) * 0.76;
      float line = min(rib, hoop);
      diffuseColor.rgb *= 0.95 + 0.09 * fract(sin(floor(ang * 14.0) * 12.9 + floor(vPad.x / 0.76) * 78.2) * 4375.85);
      if (abs(vPad.x) < 1.6) diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.27, 0.27, 0.26), 0.65 * (1.0 - smoothstep(0.006, 0.010 + fwidth(line), line)));
      if (vPad.x > 1.66 && vPad.x < 1.74) diffuseColor.rgb = vec3(0.60, 0.17, 0.035);`), []);
  const glow = useLamp('#ffd9a8', lit ? (shelter ? 2.2 : 1.35) : 0, '#0d161c');
  const status = useLamp(lit ? '#7ee3a4' : '#ff6a55', 1.4);
  const lamp = useRef<THREE.PointLight>(null);
  useFrame((_, delta) => { if (lamp.current) lamp.current.intensity = damp(lamp.current.intensity, lit ? (shelter ? 2.6 : 1.4) : 0, 3, delta); });
  return (
    <group scale={1.3 + Math.max(0, level - 1) * 0.08}>
      <mesh geometry={parts.hull} material={skin} castShadow receiveShadow />
      <mesh geometry={parts.lock} material={skin} castShadow receiveShadow />
      <mesh geometry={parts.frame} material={coat.metal} castShadow receiveShadow />
      <mesh geometry={parts.panels} material={coat.white} castShadow />
      <mesh geometry={parts.door} material={coat.dark} />
      <mesh geometry={parts.rims} material={coat.metal} />
      <mesh geometry={parts.dish} castShadow><primitive attach="material" object={coat.white} /></mesh>
      {parts.windows.map((geometry, i) => <mesh key={i} geometry={geometry} material={glow} />)}
      <mesh position={[2.93, 1.95, 0]} material={status}><sphereGeometry args={[0.045, 14, 10]} /></mesh>
      <pointLight ref={lamp} position={[0, 1.4, 1.7]} color="#ffd8a8" intensity={0} distance={6} />
    </group>
  );
}

// ---------- solar wings ----------

let cells: THREE.Texture | null = null;

export function SolarModel({ powered, storm, panelDust }: { powered: boolean; storm: boolean; panelDust: number }) {
  const turn = useRef<THREE.Group>(null);
  const coat = coats();
  const parts = useMemo(() => {
    const stand = new Steelwork();
    for (let i = 0; i < 3; i += 1) { const a = (i / 3) * Math.PI * 2 + 0.5; stand.pipe([[Math.cos(a) * 0.62, 0.04, Math.sin(a) * 0.62], [0, 0.74, 0]], 0.032, 8); stand.add(new THREE.CylinderGeometry(0.11, 0.13, 0.04, 16), Math.cos(a) * 0.62, 0.03, Math.sin(a) * 0.62); }
    stand.pipe([[0, 0.3, 0], [0, 1.12, 0]], 0.055, 12);
    stand.add(new THREE.CylinderGeometry(0.1, 0.1, 0.16, 18), 0, 0.98, 0);
    const wing = new Steelwork();
    wing.pipe([[-2.0, 0, 0], [2.0, 0, 0]], 0.035, 8);
    for (const x of [-1.98, -1.05, -0.12, 0.12, 1.05, 1.98]) wing.beam([x, -0.03, -1.2], [x, -0.03, 1.2], 0.035, 0.03);
    for (const z of [-1.2, 1.2]) for (const s of [-1, 1]) wing.beam([s * 0.12, -0.03, z], [s * 1.98, -0.03, z], 0.035, 0.03);
    return { stand: stand.build(), wing: wing.build() };
  }, []);
  const glass = useMemo(() => {
    cells ??= solarTexture();
    return new THREE.MeshStandardMaterial({ map: cells, roughness: 0.22, metalness: 0.4 });
  }, []);
  useEffect(() => () => glass.dispose(), [glass]);
  const tint = useMemo(() => ({ clean: new THREE.Color(1, 1, 1), dirty: new THREE.Color(1.9, 1.05, 0.5), glow: new THREE.Color('#b98a5e') }), []);
  useFrame(({ clock }, delta) => {
    if (turn.current) turn.current.rotation.y = damp(turn.current.rotation.y, powered ? Math.sin(clock.getElapsedTime() * 0.05) * 0.08 : -0.12, 1.1, delta);
    // Dust turns the dark cells into dull, matt ground.
    const dirt = Math.min(1, (1 - panelDust) * 1.8);
    glass.color.copy(tint.clean).lerp(tint.dirty, dirt);
    glass.emissive.copy(tint.glow).multiplyScalar(0.16 * dirt * (storm ? 0.4 : 1));
    glass.roughness = 0.22 + 0.7 * dirt;
  });
  return (
    <group>
      <mesh geometry={parts.stand} material={coat.metal} castShadow />
      <group ref={turn} position={[0, 1.12, 0]}>
        <group rotation={[0.42, 0, 0]}>
          <mesh geometry={parts.wing} material={coat.metal} castShadow />
          {[-1, 1].map((s) => (
            <group key={s} position={[s * 1.05, 0, 0]}>
              <mesh rotation={[-Math.PI / 2, 0, 0]} material={glass} castShadow receiveShadow><planeGeometry args={[1.84, 2.38]} /></mesh>
              <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, -0.012, 0]} material={coat.white}><planeGeometry args={[1.84, 2.38]} /></mesh>
            </group>
          ))}
        </group>
      </group>
    </group>
  );
}

// ---------- water, air, batteries ----------

export function WaterModel({ powered }: { powered: boolean }) {
  const coat = coats();
  const parts = useMemo(() => {
    const tanks = new Steelwork();
    const kit = new Steelwork();
    const gauges: V3[] = [];
    for (const [x, z] of [[-0.55, 0], [0.55, -0.2]]) {
      tanks.add(lathe([[0, 0.14], [0.3, 0.16], [0.45, 0.28], [0.47, 0.42], [0.47, 1.38], [0.45, 1.52], [0.3, 1.66], [0.08, 1.7], [0, 1.7]], 40), x, 0, z);
      for (const y of [0.5, 1.3]) kit.add(new THREE.TorusGeometry(0.475, 0.018, 6, 40).rotateX(Math.PI / 2), x, y, z);
      for (let i = 0; i < 4; i += 1) { const a = (i / 4) * Math.PI * 2 + 0.78; kit.pipe([[x + Math.cos(a) * 0.42, 0.42, z + Math.sin(a) * 0.42], [x + Math.cos(a) * 0.5, 0.02, z + Math.sin(a) * 0.5]], 0.028, 6); }
      kit.pipe([[x, 1.7, z], [x, 1.84, z], [x * 0.4, 1.84, z + 0.1]], 0.03, 8);
      gauges.push([x, 0.9, z + 0.482]);
    }
    kit.box(0.5, 0.42, 0.4, 0, 0.25, 0.42);
    kit.pipe([[-0.55, 0.3, 0.45], [-0.25, 0.3, 0.45]], 0.035, 8);
    kit.pipe([[0.25, 0.3, 0.45], [0.55, 0.3, 0.27]], 0.035, 8);
    kit.pipe([[0, 0.46, 0.42], [0, 1.84, 0.12]], 0.024, 8);
    return { tanks: tanks.build(), kit: kit.build(), gauges };
  }, []);
  const gauge = useLamp('#5fd0dc', powered ? 0.9 : 0.02);
  return (
    <group>
      <mesh geometry={parts.tanks} material={coat.white} castShadow receiveShadow />
      <mesh geometry={parts.kit} material={coat.metal} castShadow />
      {parts.gauges.map((at, i) => <mesh key={i} position={at} material={gauge}><boxGeometry args={[0.07, 0.62, 0.02]} /></mesh>)}
    </group>
  );
}

export function LifeSupportModel({ powered, warning }: { powered: boolean; warning: boolean }) {
  const coat = coats();
  const parts = useMemo(() => {
    const box = new Steelwork();
    box.block(-0.82, 0.82, 0.16, 1.16, -0.58, 0.58);
    const kit = new Steelwork();
    for (const x of [-0.7, 0.7]) kit.beam([x, 0.08, -0.62], [x, 0.08, 0.62], 0.12, 0.14);
    for (const x of [-0.84, 0.84]) for (const z of [-0.6, 0.6]) kit.beam([x, 0.14, z], [x, 1.18, z], 0.04);
    for (const y of [0.15, 1.17]) for (const z of [-0.6, 0.6]) kit.beam([-0.84, y, z], [0.84, y, z], 0.04);
    for (const x of [-0.42, 0.42]) { kit.pipe([[x, 1.16, -0.1], [x, 1.42, -0.1]], 0.2, 22); kit.add(new THREE.TorusGeometry(0.2, 0.02, 6, 28).rotateX(Math.PI / 2), x, 1.42, -0.1); }
    kit.pipe([[0.84, 0.5, 0.2], [1.02, 0.5, 0.2], [1.02, 0.1, 0.2]], 0.04, 8);
    kit.pipe([[0.84, 0.8, -0.2], [1.1, 0.8, -0.2], [1.1, 0.1, -0.2]], 0.04, 8);
    const slats = new Steelwork();
    for (let i = 0; i < 9; i += 1) slats.beam([-0.7, 0.3 + i * 0.045, 0.592], [0.1, 0.3 + i * 0.045, 0.592], 0.012, 0.022);
    for (const x of [-0.42, 0.42]) for (let i = 0; i < 6; i += 1) { const a = (i / 6) * Math.PI; slats.beam([x - Math.cos(a) * 0.18, 1.4, -0.1 - Math.sin(a) * 0.18], [x + Math.cos(a) * 0.18, 1.4, -0.1 + Math.sin(a) * 0.18], 0.01, 0.02); }
    return { box: box.build(), kit: kit.build(), slats: slats.build() };
  }, []);
  const lamp = useLamp(!powered || warning ? '#ff625a' : '#71e6b0', 1.5);
  return (
    <group>
      <mesh geometry={parts.box} material={coat.white} castShadow receiveShadow />
      <mesh geometry={parts.kit} material={coat.metal} castShadow />
      <mesh geometry={parts.slats} material={coat.dark} />
      {[0.3, 0.46, 0.62].map((x) => <mesh key={x} position={[x, 0.92, 0.59]} material={lamp}><cylinderGeometry args={[0.035, 0.035, 0.03, 16]} /></mesh>)}
    </group>
  );
}

export function BatteryModel({ charge }: { charge: number }) {
  const coat = coats();
  const parts = useMemo(() => {
    const boxes = new Steelwork();
    const kit = new Steelwork();
    for (let i = 0; i < 3; i += 1) {
      const x = (i - 1) * 0.57;
      boxes.block(x - 0.245, x + 0.245, 0.14, 0.88, -0.38, 0.38);
      for (let k = 0; k < 7; k += 1) kit.beam([x - 0.2 + k * 0.066, 0.92, -0.3], [x - 0.2 + k * 0.066, 0.92, 0.3], 0.014, 0.08);
      kit.pipe([[x - 0.1, 0.8, 0.385], [x - 0.1, 0.8, 0.43], [x + 0.1, 0.8, 0.43], [x + 0.1, 0.8, 0.385]], 0.012, 6);
      if (i < 2) kit.hose([x + 0.2, 0.3, 0.4], [x + 0.37, 0.3, 0.4], 0.06, 0.018);
    }
    for (const z of [-0.3, 0.3]) kit.beam([-0.9, 0.07, z], [0.9, 0.07, z], 0.1, 0.12);
    return { boxes: boxes.build(), kit: kit.build() };
  }, []);
  const lamp = useLamp(charge < 0.25 ? '#e8826b' : '#7fd9df', 0.9);
  const full = Math.max(0.05, Math.min(1, charge));
  return (
    <group>
      <mesh geometry={parts.boxes} material={coat.grey} castShadow receiveShadow />
      <mesh geometry={parts.kit} material={coat.metal} castShadow />
      {[0, 1, 2].map((i) => <mesh key={i} position={[(i - 1) * 0.57, 0.26 + full * 0.22, 0.385]} material={lamp}><boxGeometry args={[0.09, full * 0.44, 0.012]} /></mesh>)}
    </group>
  );
}

// ---------- greenhouse ----------

export function GreenhouseModel({ powered, compact }: { powered: boolean; compact: boolean }) {
  const coat = coats();
  const parts = useMemo(() => {
    const ribs = new Steelwork();
    const R = 1.5;
    for (let i = 0; i < 6; i += 1) {
      const a = (i / 6) * Math.PI;
      const arc: V3[] = [];
      for (let k = 0; k <= 22; k += 1) { const t = (k / 22) * Math.PI; const r = Math.cos(t) * R; arc.push([Math.cos(a) * r, 0.62 + Math.sin(t) * 1.42, Math.sin(a) * r]); }
      ribs.pipe(arc, 0.02, 6);
    }
    for (const [y, r] of [[0.62, 1.52], [1.36, 1.29]] as const) ribs.add(new THREE.TorusGeometry(r, 0.026, 6, 56).rotateX(Math.PI / 2), 0, y, 0);
    const base = lathe([[0, 0.05], [1.54, 0.05], [1.58, 0.1], [1.56, 0.56], [1.52, 0.62], [1.46, 0.62], [1.46, 0.3], [0, 0.3]], 56);
    const beds = new Steelwork();
    const leaves: [number, number, number, number, number][] = [];
    let seed = 77;
    const random = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    for (const z of [-0.78, 0, 0.78]) {
      const half = Math.sqrt(1.3 * 1.3 - z * z);
      beds.block(-half, half, 0.3, 0.52, z - 0.24, z + 0.24);
      for (let x = -half + 0.14; x < half - 0.1; x += 0.16) for (const s of [-0.12, 0.1]) leaves.push([x + (random() - 0.5) * 0.06, 0.52, z + s + (random() - 0.5) * 0.05, 0.75 + random() * 0.65, random() * 6.28]);
    }
    beds.beam([-1.2, 1.5, -0.3], [1.2, 1.5, -0.3], 0.05);
    beds.beam([-1.2, 1.5, 0.3], [1.2, 1.5, 0.3], 0.05);
    // A plant: eight bent leaves around a stem.
    const plant = new Steelwork();
    for (let i = 0; i < 8; i += 1) {
      const a = i * 2.4;
      const l = 0.10 + 0.05 * ((i * 7) % 3);
      const c = Math.cos(a);
      const s = Math.sin(a);
      const w = 0.032;
      const p: V3 = [c * 0.012, 0.03 + i * 0.012, s * 0.012];
      const q: V3 = [c * l * 0.6, 0.11 + i * 0.02, s * l * 0.6];
      const e: V3 = [c * l, 0.08 + i * 0.022, s * l];
      plant.face([p[0], p[1], p[2]], [q[0] - s * w, q[1], q[2] + c * w], [e[0], e[1], e[2]], [q[0] + s * w, q[1], q[2] - c * w]);
    }
    return { ribs: ribs.build(), base, beds: beds.build(), leaves, plant: plant.build() };
  }, []);
  const film = useMemo(() => new THREE.MeshPhysicalMaterial({ color: '#dfeae6', roughness: 0.14, metalness: 0, transparent: true, opacity: 0.2, side: THREE.DoubleSide, depthWrite: false, clearcoat: 0.6 }), []);
  const green = useMemo(() => new THREE.MeshStandardMaterial({ color: '#4f8f45', roughness: 0.75, side: THREE.DoubleSide, vertexColors: false }), []);
  const strips = useLamp('#ff9bd8', powered ? 2.4 : 0);
  useEffect(() => () => { film.dispose(); green.dispose(); }, [film, green]);
  const plants = useRef<THREE.InstancedMesh>(null);
  const light = useRef<THREE.PointLight>(null);
  useEffect(() => {
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    parts.leaves.forEach(([x, y, z, s, a], i) => { m.makeRotationY(a).scale(new THREE.Vector3(s, s * 1.15, s)).setPosition(x, y, z); plants.current?.setMatrixAt(i, m); plants.current?.setColorAt(i, c.setHSL(0.27 + 0.05 * Math.sin(i * 3.1), 0.42, 0.42 + 0.12 * Math.sin(i * 1.7))); });
    if (plants.current) { plants.current.instanceMatrix.needsUpdate = true; if (plants.current.instanceColor) plants.current.instanceColor.needsUpdate = true; }
  }, [parts]);
  useFrame((_, delta) => { if (light.current) light.current.intensity = damp(light.current.intensity, powered ? 2.2 : 0, 3, delta); green.color.lerp(new THREE.Color(powered ? '#ffffff' : '#9a8a55'), 1 - Math.exp(-delta * 0.8)); });
  return (
    <group scale={compact ? 0.72 : 1}>
      <mesh geometry={parts.base} material={coat.white} castShadow receiveShadow />
      <mesh geometry={parts.beds} material={coat.metal} castShadow receiveShadow />
      <instancedMesh ref={plants} args={[parts.plant, green, parts.leaves.length]} castShadow />
      <mesh geometry={parts.ribs} material={coat.metal} castShadow />
      {[-0.3, 0.3].map((z) => <mesh key={z} position={[0, 1.465, z]} material={strips}><boxGeometry args={[2.2, 0.02, 0.05]} /></mesh>)}
      <mesh position={[0, 0.62, 0]} scale={[1.5, 1.42, 1.5]} material={film} renderOrder={3}><sphereGeometry args={[1, 48, 20, 0, Math.PI * 2, 0, Math.PI / 2]} /></mesh>
      <pointLight ref={light} position={[0, 1.25, 0]} color="#f7b3dc" intensity={0} distance={5} />
    </group>
  );
}

// ---------- reactor, drill, berm ----------

export function FissionModel({ powered }: { powered: boolean }) {
  const coat = coats();
  const parts = useMemo(() => {
    // Core and shield below, engines in the middle, an umbrella of radiators on top.
    const body = lathe([[0, 0.06], [0.5, 0.06], [0.52, 0.12], [0.5, 0.7], [0.3, 1.02], [0.28, 1.06], [0.28, 1.5], [0.22, 1.56], [0.1, 1.6], [0.1, 2.5], [0, 2.52]], 48);
    const kit = new Steelwork();
    for (let i = 0; i < 8; i += 1) { const a = (i / 8) * Math.PI * 2; kit.pipe([[Math.cos(a) * 0.33, 1.08, Math.sin(a) * 0.33], [Math.cos(a) * 0.33, 1.46, Math.sin(a) * 0.33]], 0.05, 10, true); }
    for (let i = 0; i < 3; i += 1) { const a = (i / 3) * Math.PI * 2 + 0.4; kit.pipe([[Math.cos(a) * 0.48, 0.5, Math.sin(a) * 0.48], [Math.cos(a) * 0.95, 0.04, Math.sin(a) * 0.95]], 0.035, 8); kit.add(new THREE.CylinderGeometry(0.13, 0.15, 0.04, 16), Math.cos(a) * 0.95, 0.03, Math.sin(a) * 0.95); }
    const fan = new Steelwork();
    for (let i = 0; i < 16; i += 1) {
      const a0 = ((i + 0.06) / 16) * Math.PI * 2;
      const a1 = ((i + 0.94) / 16) * Math.PI * 2;
      const at = (a: number, r: number, y: number): V3 => [Math.cos(a) * r, y, Math.sin(a) * r];
      fan.face(at(a0, 0.14, 2.56), at(a1, 0.14, 2.56), at(a1, 1.5, 2.12), at(a0, 1.5, 2.12));
      fan.face(at(a1, 0.14, 2.54), at(a0, 0.14, 2.54), at(a0, 1.5, 2.10), at(a1, 1.5, 2.10));
      kit.pipe([at((a0 + a1) / 2, 0.1, 2.53), at((a0 + a1) / 2, 1.48, 2.1)], 0.012, 5);
    }
    return { body, kit: kit.build(), fan: fan.build() };
  }, []);
  const lamp = useLamp(powered ? '#9fe3b6' : '#d8a35f', powered ? 1.8 : 0.4);
  return (
    <group>
      <mesh geometry={parts.body} material={coat.white} castShadow receiveShadow />
      <mesh geometry={parts.kit} material={coat.metal} castShadow />
      <mesh geometry={parts.fan} material={coat.dark} castShadow receiveShadow />
      <mesh position={[0, 2.6, 0]} material={lamp}><sphereGeometry args={[0.06, 14, 10]} /></mesh>
    </group>
  );
}

export function DrillModel({ powered }: { powered: boolean }) {
  const coat = coats();
  const string = useRef<THREE.Mesh>(null);
  const parts = useMemo(() => {
    const rig = new Steelwork();
    // A lattice mast on a skid, with the drill string running down its middle.
    const corner = (i: number, y: number): V3 => { const w = 0.3 - y * 0.05; return [(i === 0 || i === 3 ? -1 : 1) * w, y, (i < 2 ? -1 : 1) * w]; };
    for (let i = 0; i < 4; i += 1) { rig.beam(corner(i, 0.2), corner(i, 2.7), 0.045); for (let k = 0; k < 5; k += 1) { rig.beam(corner(i, 0.2 + k * 0.5), corner((i + 1) % 4, 0.7 + k * 0.5), 0.022); rig.beam(corner(i, 0.7 + k * 0.5), corner((i + 1) % 4, 0.7 + k * 0.5), 0.022); } }
    for (const z of [-0.45, 0.45]) rig.beam([-0.8, 0.09, z], [1.75, 0.09, z], 0.12, 0.14);
    for (const x of [-0.7, 0.45, 1.6]) rig.beam([x, 0.12, -0.45], [x, 0.12, 0.45], 0.08);
    rig.box(0.34, 0.3, 0.34, 0, 2.55, 0);
    rig.hose([0.17, 2.5, 0], [1.0, 1.05, 0], 0.1, 0.03);
    const drum = new Steelwork();
    drum.add(lathe([[0, 0.2], [0.34, 0.22], [0.4, 0.32], [0.4, 0.98], [0.34, 1.08], [0, 1.1]], 36), 1.25, 0, 0);
    const bit = new Steelwork();
    bit.pipe([[0, 0.0, 0], [0, 2.4, 0]], 0.045, 10);
    const thread: V3[] = [];
    for (let i = 0; i <= 90; i += 1) { const a = i * 0.5; thread.push([Math.cos(a) * 0.075, 0.02 + i * 0.012, Math.sin(a) * 0.075]); }
    bit.pipe(thread, 0.014, 5);
    // A ring of cuttings around the hole.
    const heap = lathe([[0.1, -0.02], [0.2, 0.09], [0.32, 0.1], [0.62, 0.0]], 36);
    return { rig: rig.build(), drum: drum.build(), bit: bit.build(), heap };
  }, []);
  const soil = useMemo(() => new THREE.MeshStandardMaterial({ color: new THREE.Color(0.13, 0.075, 0.042), roughness: 1 }), []);
  useEffect(() => () => soil.dispose(), [soil]);
  const lamp = useLamp('#8fe0e6', powered ? 1.2 : 0.02);
  useFrame((_, delta) => { if (string.current && powered) string.current.rotation.y += delta * 5; });
  return (
    <group>
      <mesh geometry={parts.rig} material={coat.metal} castShadow />
      <mesh geometry={parts.drum} material={coat.white} castShadow receiveShadow />
      <mesh ref={string} geometry={parts.bit} material={coat.dark} castShadow />
      <mesh geometry={parts.heap} material={soil} receiveShadow />
      <mesh position={[1.25, 0.68, 0.402]} material={lamp}><boxGeometry args={[0.06, 0.42, 0.02]} /></mesh>
    </group>
  );
}

// Regolith berm: bags filled with soil, stacked like bricks around the habitat and backed with loose
// ground, open at the airlock (+x).
export function BermModel() {
  const bags = useRef<THREE.InstancedMesh>(null);
  const layout = useMemo(() => {
    const list: { x: number; y: number; z: number; turn: number; size: number }[] = [];
    let seed = 41;
    const random = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    const a = 5.35;
    const b = 3.55;
    for (let row = 0; row < 5; row += 1) {
      const shrink = 1 - row * 0.035;
      const count = 44;
      for (let i = 0; i < count; i += 1) {
        const t = ((30 + ((i + (row % 2) * 0.5) / count) * 300) * Math.PI) / 180;
        if (t > (330 * Math.PI) / 180) continue;
        const x = Math.cos(t) * a * shrink;
        const z = Math.sin(t) * b * shrink;
        list.push({ x, y: 0.14 + row * 0.235, z, turn: Math.atan2(-Math.cos(t) * b, -Math.sin(t) * a) + (random() - 0.5) * 0.12, size: 0.94 + random() * 0.14 });
      }
    }
    return list;
  }, []);
  const bag = useMemo(() => {
    const g = new THREE.BoxGeometry(0.66, 0.26, 0.42, 6, 4, 4);
    const p = g.getAttribute('position') as THREE.BufferAttribute;
    // Pressed at the corners, bulging in the middle.
    for (let i = 0; i < p.count; i += 1) { const u = p.getX(i) / 0.33; const v = p.getY(i) / 0.13; const w = p.getZ(i) / 0.21; const r = 1 - 0.16 * (u ** 4 * v ** 2 + u ** 4 * w ** 2) - 0.1 * v * v * w * w; p.setXYZ(i, p.getX(i) * (1 - 0.05 * v * v), p.getY(i) * r * (1 - 0.28 * u ** 6), p.getZ(i) * r * (1 - 0.2 * u ** 6)); }
    g.computeVertexNormals();
    return g;
  }, []);
  const cloth = useMemo(() => paint({ color: [0.30, 0.205, 0.125], roughness: 0.96, grime: 0.7 }), []);
  useEffect(() => {
    const m = new THREE.Matrix4();
    const c = new THREE.Color();
    layout.forEach((item, i) => { m.makeRotationY(item.turn).scale(new THREE.Vector3(item.size, item.size, item.size)).setPosition(item.x, item.y, item.z); bags.current?.setMatrixAt(i, m); bags.current?.setColorAt(i, c.setScalar(0.82 + ((i * 37) % 11) / 30)); });
    if (bags.current) { bags.current.instanceMatrix.needsUpdate = true; if (bags.current.instanceColor) bags.current.instanceColor.needsUpdate = true; }
  }, [layout]);
  return <instancedMesh ref={bags} args={[bag, cloth, layout.length]} castShadow receiveShadow frustumCulled={false} />;
}
