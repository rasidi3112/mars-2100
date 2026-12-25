import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import type { LaunchSiteId } from '../mission/launchSites';
import { MobileLauncher } from './LaunchTower';
import { LAUNCH_LOOKS } from './launchLook';
import { DECK_Y, FENCE_RADIUS, LIGHTNING, LIGHTNING_TOP, MOUND_FOOT, MOUND_TOP, MOUND_Y, PLATFORM, SPHERES, TRENCH_HALF, WATER_TOWER } from './launchLayout';
import { Steelwork, cladding, galvanised, glazing, lamp, paint, paintWhite, rubber, scorched, steelDark, steelGrey } from './padKit';
import type { Signal } from './entryVehicle';

// The launch pad and what stands around it. The layout is in launchLayout.ts, the tower and the
// access arm in LaunchTower.tsx; the lawns and roads belong to the ground shader (launchWorld.ts).

const concrete = paint({
  color: [0.37, 0.355, 0.32], roughness: 0.93, grime: 0.55, panels: [7.5, 7.5],
  // Soot along the trench, and paler tracks where the crawler has polished the slabs.
  extra: `float soot = exp(-max(abs(vPad.x) - 10.0, 0.0) * 0.11) * exp(-max(abs(vPad.z) - 34.0, 0.0) * 0.022);
    soot *= 0.35 + 0.9 * broad.g;
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.052, 0.049, 0.045), clamp(soot, 0.0, 0.82));
    float track = (1.0 - smoothstep(5.6, 6.8, abs(abs(vPad.x) - 20.5))) * step(8.0, vPad.z);
    diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.40, 0.37, 0.31) * (0.8 + 0.4 * fine.g), track * 0.65);`,
});
const trenchWall = paint({
  color: [0.27, 0.255, 0.235], roughness: 0.95, grime: 0.8, streaks: 0.9, panels: [3.75, 3],
  extra: 'float burnt = exp(-max(abs(vPad.z) - 12.0, 0.0) * 0.028); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.034, 0.031, 0.028), burnt * (0.62 + 0.5 * broad.r));',
});
const stone = paint({ color: [0.35, 0.305, 0.235], roughness: 1, grime: 0.9 });

type P3 = [number, number, number];

function useBuilt<T extends Record<string, THREE.BufferGeometry>>(make: () => T): T {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const parts = useMemo(make, []);
  useEffect(() => () => { for (const geometry of Object.values(parts)) geometry.dispose(); }, [parts]);
  return parts;
}

// ---------- hardstand ----------

// The octagon at height 0..MOUND_Y, cut in two by the flame trench along z.
function buildHardstand() {
  const top = new Steelwork();
  const slope = new Steelwork();
  const walls = new Steelwork();
  const edge = new Steelwork();
  const stones = new Steelwork();
  const burnt = new Steelwork();
  const flat = Math.cos(Math.PI / 8);
  const half = Math.sin(Math.PI / 8);
  const T = TRENCH_HALF;
  for (const s of [1, -1]) {
    const ring = (r: number, y: number): P3[] => ([[T, r * flat], [r * half, r * flat], [r * flat, r * half], [r * flat, -r * half], [r * half, -r * flat], [T, -r * flat]] as [number, number][]).map(([x, z]) => [x * s, y, z]);
    const a = ring(MOUND_TOP, MOUND_Y);
    const b = ring(MOUND_FOOT, 0);
    const shoulder = ring(MOUND_TOP + 5, MOUND_Y - (5 * MOUND_Y) / (MOUND_FOOT - MOUND_TOP));
    if (s > 0) top.face(...a); else top.face(...[...a].reverse());
    for (let i = 0; i + 1 < a.length; i += 1) {
      const strip = s > 0 ? [shoulder[i], shoulder[i + 1], a[i + 1], a[i]] : [shoulder[i + 1], shoulder[i], a[i], a[i + 1]];
      const bank = s > 0 ? [b[i], b[i + 1], shoulder[i + 1], shoulder[i]] : [b[i + 1], b[i], shoulder[i], shoulder[i + 1]];
      top.face(...strip);
      slope.face(...bank);
    }
    // Trench walls down to the floor, with a kerb and a rail along the edge.
    const zTop = MOUND_TOP * flat;
    const zFoot = MOUND_FOOT * flat;
    const x = T * s;
    const wall: P3[] = [[x, 0.3, zFoot], [x, 0.3, -zFoot], [x, MOUND_Y, -zTop], [x, MOUND_Y, zTop]];
    walls.face(...(s > 0 ? wall : [...wall].reverse()));
    edge.block(Math.min(x, x + s * 1.3), Math.max(x, x + s * 1.3), MOUND_Y, MOUND_Y + 0.45, -zTop, PLATFORM.back - 3).block(Math.min(x, x + s * 1.3), Math.max(x, x + s * 1.3), MOUND_Y, MOUND_Y + 0.45, PLATFORM.front + 3, zTop);
    // Two tracks of river stone lead the crawler up from the south.
    const [x0, x1] = [14.2, 26.8].map((v) => v * s);
    const lift = 0.14;
    const track: P3[] = [[x0, 0.12, 262], [x1, 0.12, 262], [x1, MOUND_Y + lift, zTop - 2], [x0, MOUND_Y + lift, zTop - 2]];
    stones.face(...(s > 0 ? track : [...track].reverse()));
    for (const e of [x0, x1]) {
      const out = Math.sign(e - (x0 + x1) / 2);
      const side: P3[] = [[e, -2, 262], [e, -2, zTop - 2], [e, MOUND_Y + lift, zTop - 2], [e, 0.12, 262]];
      stones.face(...(out > 0 ? side : [...side].reverse()));
    }
  }
  const zFoot = MOUND_FOOT * flat;
  walls.face([-T, 0.3, zFoot + 24], [T, 0.3, zFoot + 24], [T, 0.3, -zFoot - 24], [-T, 0.3, -zFoot - 24]);
  // The deflector under the rocket turns the exhaust toward both ends of the trench.
  const ridge = 9.4;
  const foot = 21;
  const curve: [number, number][] = [];
  for (let i = 0; i <= 8; i += 1) { const t = i / 8; curve.push([t * foot, 0.35 + ridge * (1 - t) ** 2.1]); }
  for (let i = 0; i < 8; i += 1) {
    const [z0, y0] = curve[i];
    const [z1, y1] = curve[i + 1];
    burnt.face([-T + 0.1, y1, z1], [T - 0.1, y1, z1], [T - 0.1, y0, z0], [-T + 0.1, y0, z0]).face([T - 0.1, y1, -z1], [-T + 0.1, y1, -z1], [-T + 0.1, y0, -z0], [T - 0.1, y0, -z0]);
  }
  return { top: top.build(), slope: slope.build(), walls: walls.build(), edge: edge.build(), stones: stones.build(), burnt: burnt.build() };
}

function Hardstand({ siteId }: { siteId: LaunchSiteId }) {
  const g = useBuilt(buildHardstand);
  const look = LAUNCH_LOOKS[siteId];
  const grass = useMemo(() => paint({
    color: look.lawn, roughness: 1, grime: 1.3,
    // Worn patches of this site's soil, and the darker foot of the slope.
    extra: `float bare = smoothstep(0.55, 0.8, broad.r * 0.55 + fine.g * 0.45);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(${look.soil.map((v) => (v * 0.9).toFixed(4)).join(', ')}) * (0.7 + 0.6 * fine.r), bare * 0.55);`,
  }), [look]);
  useEffect(() => () => grass.dispose(), [grass]);
  return (
    <group>
      <mesh geometry={g.top} material={concrete} receiveShadow />
      <mesh geometry={g.slope} material={grass} receiveShadow />
      <mesh geometry={g.walls} material={trenchWall} receiveShadow />
      <mesh geometry={g.edge} material={concrete} castShadow receiveShadow />
      <mesh geometry={g.stones} material={stone} receiveShadow />
      <mesh geometry={g.burnt} material={scorched} receiveShadow />
    </group>
  );
}

// ---------- pipes, tanks, masts, buildings ----------

function buildSite(view: number) {
  const pale = new Steelwork();
  const grey = new Steelwork();
  const thin = new Steelwork();
  const dark = new Steelwork();
  const walls = new Steelwork();
  const windows = new Steelwork();
  const lights = new Steelwork();
  const slopeY = (r: number) => THREE.MathUtils.clamp(((MOUND_FOOT - r) / (MOUND_FOOT - MOUND_TOP)) * MOUND_Y, 0, MOUND_Y);

  // Lightning towers: lattice masts that carry the wires over the pad.
  for (const [cx, cz] of LIGHTNING) {
    const height = 150;
    const sections = 15;
    const width = (i: number) => 8.6 - (7.2 * i) / sections;
    for (let i = 0; i < sections; i += 1) {
      const y0 = (i / sections) * height;
      const y1 = ((i + 1) / sections) * height;
      const w0 = width(i);
      const w1 = width(i + 1);
      const leg = 0.52 - i * 0.02;
      const c0: P3[] = [[cx - w0, y0, cz - w0], [cx + w0, y0, cz - w0], [cx + w0, y0, cz + w0], [cx - w0, y0, cz + w0]];
      const c1: P3[] = [[cx - w1, y1, cz - w1], [cx + w1, y1, cz - w1], [cx + w1, y1, cz + w1], [cx - w1, y1, cz + w1]];
      for (let k = 0; k < 4; k += 1) {
        const n = (k + 1) % 4;
        grey.beam(c0[k], c1[k], leg).beam(c1[k], c1[n], leg * 0.55);
        grey.beam(c0[k], c1[n], leg * 0.42).beam(c0[n], c1[k], leg * 0.42);
      }
    }
    pale.pipe([[cx, height, cz], [cx, LIGHTNING_TOP - 1, cz]], 0.62, 12, true);
    grey.box(3.4, 0.3, 3.4, cx, height, cz);
    lights.box(0.7, 0.7, 0.7, cx + 1.6, height + 0.6, cz);
    dark.block(cx - 10.6, cx - 6.8, 0, 1.1, cz - 10.6, cz - 6.8).block(cx + 6.8, cx + 10.6, 0, 1.1, cz - 10.6, cz - 6.8).block(cx - 10.6, cx - 6.8, 0, 1.1, cz + 6.8, cz + 10.6).block(cx + 6.8, cx + 10.6, 0, 1.1, cz + 6.8, cz + 10.6);
  }

  // Water tower: its water floods the pad at ignition to damp the sound. The mains run to the deck.
  {
    const [x, z] = WATER_TOWER;
    const profile: [number, number][] = [[5.6, 0], [4.1, 3], [3.2, 8], [2.7, 20], [2.7, 62], [3.6, 68], [7.4, 73], [11.6, 77.4], [13, 81], [12.6, 84.4], [9.6, 87.6], [5, 89.4], [0.01, 90]];
    pale.add(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), 40), x, 0, z);
    thin.pipe([[x + 2.9, 2, z + 0.4], [x + 2.9, 66, z + 0.4]], 0.09, 6).pipe([[x + 2.9, 2, z - 0.4], [x + 2.9, 66, z - 0.4]], 0.09, 6);
    lights.box(0.6, 0.6, 0.6, x, 90.4, z);
    for (const dx of [-1.5, 1.5]) {
      const path: P3[] = [[x - 5, 1.5, z + dx * 1.3 + 3], [104, 1.5, -118 + dx * 1.4]];
      for (let i = 0; i <= 6; i += 1) { const t = i / 6; const px = THREE.MathUtils.lerp(100, 33, t) + dx * 0.4; const pz = THREE.MathUtils.lerp(-110, -30, t) + dx * 1.2; path.push([px, slopeY(Math.hypot(px, pz) * 1.03) + 1.5, pz]); }
      path.push([29.5, MOUND_Y + 1.5, -26 + dx], [27.6, MOUND_Y + 3, -25 + dx], [27, DECK_Y - 3, -25 + dx], [24.6, DECK_Y - 2.4, -25 + dx]);
      grey.pipe(path, 0.95, 14);
      for (let i = 2; i < path.length - 4; i += 1) { const [px, py, pz] = path[i]; dark.block(px - 1.2, px + 1.2, py - 3.4, py - 0.6, pz - 0.4, pz + 0.4); }
    }
  }

  // Liquid hydrogen and liquid oxygen spheres on their legs, and the lines to the pad.
  for (const [x, z] of SPHERES) {
    const side = Math.sign(x);
    pale.add(new THREE.SphereGeometry(12.5, 40, 26), x, 16.4, z);
    for (let i = 0; i < 12; i += 1) {
      const a = (i / 12) * Math.PI * 2;
      const n = ((i + 1) / 12) * Math.PI * 2;
      const p = (t: number, r: number, y: number): P3 => [x + Math.cos(t) * r, y, z + Math.sin(t) * r];
      grey.pipe([p(a, 11.4, 0), p(a, 11.4, 15)], 0.42, 10);
      grey.beam(p(a, 11.4, 1.2), p(n, 11.4, 10.4), 0.16).beam(p(n, 11.4, 1.2), p(a, 11.4, 10.4), 0.16).beam(p(a, 11.4, 10.6), p(n, 11.4, 10.6), 0.26);
    }
    // Platform on the top, reached by a stair that winds round the tank.
    grey.add(new THREE.CylinderGeometry(3.4, 3.4, 0.2, 20), x, 29.3, z);
    const ring: P3[] = [];
    for (let i = 0; i <= 16; i += 1) { const a = (i / 16) * Math.PI * 2; ring.push([x + Math.cos(a) * 3.3, 29.4, z + Math.sin(a) * 3.3]); }
    thin.rail(ring, 1.1, 2, 0.08);
    const steps: P3[] = [];
    for (let i = 0; i <= 22; i += 1) { const t = i / 22; const y = 1 + t * 28.2; const r = Math.sqrt(Math.max(0, 12.9 ** 2 - Math.max(0, y - 16.4) ** 2)) + 0.7; const a = 0.4 + t * 3.6; steps.push([x + Math.cos(a) * r, y, z + Math.sin(a) * r]); }
    for (let i = 1; i < steps.length; i += 1) grey.beam(steps[i - 1], steps[i], 1.1, 0.14);
    thin.rail(steps, 1.1, 3, 0.07);
    const route: P3[] = [[x - side * 8, 2.6, z + 13], [x - side * 30, 2.6, z + 40], [side * 168, 2.6, -118]];
    for (let i = 0; i <= 5; i += 1) { const t = i / 5; const px = side * THREE.MathUtils.lerp(150, 34, t); const pz = THREE.MathUtils.lerp(-104, -36, t); route.push([px, slopeY(Math.hypot(px, pz) * 1.03) + 2.6, pz]); }
    route.push([side * 28, MOUND_Y + 2.6, -34], [side * 26.4, MOUND_Y + 3.4, -34], [side * 26.2, DECK_Y - 1.6, -34]);
    for (const [dy, r] of [[0, 0.34], [0.75, 0.2], [-0.5, 0.15]] as const) pale.pipe(route.map(([px, py, pz]) => [px, py + dy, pz + dy * 0.8]), r, 8);
    for (let i = 1; i < 7; i += 1) for (const t of [0, 0.33, 0.66]) {
      const [ax, ay, az] = route[i];
      const [bx, by, bz] = route[i + 1];
      const p: P3 = [ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t];
      dark.block(p[0] - 0.15, p[0] + 0.15, p[1] - 4, p[1] - 0.7, p[2] - 0.15, p[2] + 0.15).box(0.3, 0.22, 2.4, p[0], p[1] - 0.72, p[2]);
    }
    // Tanker dock and a vaporiser beside the tank.
    walls.block(x - side * 26 - 4, x - side * 26 + 4, 0, 4.2, z - 12, z - 2);
    for (let i = 0; i < 9; i += 1) thin.block(x + side * (4 + i * 1.2) - 0.25, x + side * (4 + i * 1.2) + 0.25, 0.4, 5.2, z + 18, z + 23);
  }

  // Flood lights on tall poles around the hardstand.
  for (let i = 0; i < 10; i += 1) {
    const a = ((i + 0.5) / 10) * Math.PI * 2;
    const x = Math.cos(a) * 208;
    const z = Math.sin(a) * 208;
    // None over the crawlerway, and none in front of the lift-off camera.
    if (Math.abs(x) < 36 && z > 0) continue;
    if (Math.abs(Math.atan2(Math.sin(a - view), Math.cos(a - view))) < 0.24) continue;
    grey.pipe([[x, 0, z], [x, 31, z]], 0.34, 8);
    const across: P3 = [-Math.sin(a), 0, Math.cos(a)];
    grey.beam([x - across[0] * 3, 31, z - across[2] * 3], [x + across[0] * 3, 31, z + across[2] * 3], 0.3).beam([x - across[0] * 3, 29.4, z - across[2] * 3], [x + across[0] * 3, 29.4, z + across[2] * 3], 0.3);
    for (const y of [29.4, 31]) for (const k of [-2.3, -0.75, 0.75, 2.3]) {
      const px = x + across[0] * k;
      const pz = z + across[2] * k;
      dark.box(1.1, 0.9, 1.1, px, y, pz);
      lights.box(0.75, 0.62, 0.75, px - Math.cos(a) * 0.3, y - 0.06, pz - Math.sin(a) * 0.3);
    }
  }

  // Support buildings in the two yards, with doors, windows and plant on the roofs.
  const building = (x: number, z: number, w: number, d: number, h: number, storeys: number, doors: number) => {
    walls.block(x - w / 2, x + w / 2, 0, h, z - d / 2, z + d / 2);
    grey.block(x - w / 2 - 0.35, x + w / 2 + 0.35, h, h + 0.5, z - d / 2 - 0.35, z + d / 2 + 0.35);
    for (let s = 0; s < storeys; s += 1) for (const e of [-1, 1]) for (let px = x - w / 2 + 2; px < x + w / 2 - 2; px += 3.2) {
      if (s === 0 && Math.abs(px - x) < doors * 3) continue;
      const y = 1.3 + s * 3.7;
      windows.block(px, px + 2.1, y, y + 1.5, e > 0 ? z + d / 2 : z - d / 2 - 0.06, e > 0 ? z + d / 2 + 0.06 : z - d / 2);
    }
    for (let i = 0; i < doors; i += 1) { const px = x + (i - (doors - 1) / 2) * 5.4; for (const e of [-1, 1]) dark.block(px - 2.1, px + 2.1, 0, Math.min(4.6, h - 1), e > 0 ? z + d / 2 : z - d / 2 - 0.1, e > 0 ? z + d / 2 + 0.1 : z - d / 2); }
    for (let i = 0; i < Math.round(w / 9); i += 1) { const px = x - w / 2 + 5 + i * 8; pale.block(px - 1.6, px + 1.6, h + 0.5, h + 2.1, z - 1.6, z + 1.6); dark.block(px - 1.1, px + 1.1, h + 2.1, h + 2.2, z - 1.1, z + 1.1); }
  };
  building(-306, 158, 46, 18, 11.4, 3, 1);
  building(-277, 183, 24, 12, 5.4, 1, 3);
  building(-334, 184, 14, 12, 4.4, 1, 1);
  building(238, 84, 32, 18, 9.2, 2, 2);
  building(268, 100, 16, 10, 4.6, 1, 1);
  building(-236, 150, 12, 9, 4.2, 1, 1);
  for (let i = 0; i < 4; i += 1) pale.add(new THREE.CapsuleGeometry(1.5, 7.5, 6, 16), 262 + i * 4.4, 2.3, 72, new THREE.Matrix4().makeRotationX(Math.PI / 2));
  thin.pipe([[-290, 12, 158], [-290, 27, 158]], 0.16, 6);
  pale.add(new THREE.SphereGeometry(2.4, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.62), -300, 13.2, 156).add(new THREE.SphereGeometry(1.7, 18, 12, 0, Math.PI * 2, 0, Math.PI * 0.62), -314, 12.8, 160);

  // Bunkers and cabinets on the hardstand itself.
  walls.block(56, 68, MOUND_Y, MOUND_Y + 4.2, -34, -20).block(-70, -58, MOUND_Y, MOUND_Y + 3.8, -30, -16).block(-52, -44, MOUND_Y, MOUND_Y + 3, 40, 50);
  dark.block(57.4, 60, MOUND_Y, MOUND_Y + 2.6, -20, -19.9).block(-66, -63.6, MOUND_Y, MOUND_Y + 2.6, -16, -15.9).block(40, 46, MOUND_Y, MOUND_Y + 2.2, 46, 49);
  thin.rail([[TRENCH_HALF + 0.7, MOUND_Y + 0.45, PLATFORM.front + 4], [TRENCH_HALF + 0.7, MOUND_Y + 0.45, 84]], 1.1, 3, 0.07).rail([[-TRENCH_HALF - 0.7, MOUND_Y + 0.45, PLATFORM.front + 4], [-TRENCH_HALF - 0.7, MOUND_Y + 0.45, 84]], 1.1, 3, 0.07);
  thin.rail([[TRENCH_HALF + 0.7, MOUND_Y + 0.45, -84], [TRENCH_HALF + 0.7, MOUND_Y + 0.45, PLATFORM.back - 4]], 1.1, 3, 0.07).rail([[-TRENCH_HALF - 0.7, MOUND_Y + 0.45, -84], [-TRENCH_HALF - 0.7, MOUND_Y + 0.45, PLATFORM.back - 4]], 1.1, 3, 0.07);
  return { pale: pale.build(), grey: grey.build(), thin: thin.build(), dark: dark.build(), walls: walls.build(), windows: windows.build(), lights: lights.build() };
}

function buildWires() {
  const points: number[] = [];
  const sag = (a: THREE.Vector3, b: THREE.Vector3, drop: number) => {
    const steps = 18;
    for (let i = 0; i < steps; i += 1) for (const t of [i / steps, (i + 1) / steps]) { const p = a.clone().lerp(b, t); points.push(p.x, p.y - Math.sin(t * Math.PI) * drop, p.z); }
  };
  LIGHTNING.forEach(([x, z], i) => {
    const [nx, nz] = LIGHTNING[(i + 1) % LIGHTNING.length];
    sag(new THREE.Vector3(x, LIGHTNING_TOP, z), new THREE.Vector3(nx, LIGHTNING_TOP, nz), 16);
    const out = new THREE.Vector3(x, 0, z).normalize().multiplyScalar(170);
    sag(new THREE.Vector3(x, LIGHTNING_TOP, z), new THREE.Vector3(x + out.x, 0, z + out.z), 6);
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(points, 3));
  return { wires: geometry };
}

// ---------- fence and vehicles ----------

const vanWhite = paint({ color: [0.78, 0.78, 0.76], roughness: 0.32, grime: 0.12 });
const CAR_COLOURS = ['#e8e8e4', '#c9ccd0', '#2b2f36', '#7d1d18', '#27436b', '#8d8f8c', '#d8d4c8'];

function Vehicles() {
  const cars = useRef<THREE.InstancedMesh>(null);
  const cabins = useRef<THREE.InstancedMesh>(null);
  const spots = useMemo(() => {
    const list: { x: number; z: number; turn: number; size: number }[] = [];
    for (let row = 0; row < 3; row += 1) for (let i = 0; i < 17; i += 1) if ((i * 7 + row * 5) % 11 < 8) list.push({ x: -346 + i * 4.6, z: 73 + row * 19, turn: 0, size: 1 });
    // Trucks and service cars along the ring road and in the yards.
    for (const a of [0.35, 0.62, 2.2, 2.9, 3.6, 5.6]) list.push({ x: Math.cos(a) * 304, z: Math.sin(a) * 304, turn: -a, size: 1.35 });
    for (const [x, z, turn] of [[222, 70, 0.3], [226, 66, 0.3], [-262, 140, 1.5], [-268, 140, 1.5], [262, -218, 0.8]]) list.push({ x, z, turn, size: 1.5 });
    return list;
  }, []);
  useEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const tint = new THREE.Color();
    spots.forEach(({ x, z, turn, size }, i) => {
      q.setFromAxisAngle(up, turn);
      cars.current?.setMatrixAt(i, m.compose(new THREE.Vector3(x, 0.72 * size, z), q, new THREE.Vector3(1.8 * size, 0.78 * size, 4.4 * size)));
      cabins.current?.setMatrixAt(i, m.compose(new THREE.Vector3(x, 1.34 * size, z), q, new THREE.Vector3(1.6 * size, 0.6 * size, 2.3 * size)));
      tint.set(size > 1 ? '#e4e3dc' : CAR_COLOURS[i % CAR_COLOURS.length]);
      cars.current?.setColorAt(i, tint);
    });
    for (const mesh of [cars.current, cabins.current]) if (mesh) { mesh.instanceMatrix.needsUpdate = true; if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true; mesh.computeBoundingSphere(); }
  }, [spots]);
  // The crew's van waits at the foot of the tower.
  const van = useBuilt(() => {
    const body = new Steelwork();
    const dark = new Steelwork();
    const wheels = new Steelwork();
    for (const [x, z] of [[36, -8], [36, 1.5]]) {
      const y = MOUND_Y;
      body.block(x - 1.15, x + 1.15, y + 0.5, y + 1.35, z - 3.4, z + 3.4).block(x - 1.1, x + 1.1, y + 1.95, y + 2.75, z - 3.2, z + 2.3);
      dark.block(x - 1.12, x + 1.12, y + 1.35, y + 1.95, z - 3.25, z + 2.7);
      for (const dx of [-1.05, 1.05]) for (const dz of [-2.2, 2.1]) wheels.add(new THREE.CylinderGeometry(0.42, 0.42, 0.3, 14), x + dx, y + 0.42, z + dz, new THREE.Matrix4().makeRotationZ(Math.PI / 2));
    }
    return { body: body.build(), dark: dark.build(), wheels: wheels.build() };
  });
  return (
    <group>
      <instancedMesh ref={cars} args={[undefined, undefined, spots.length]}><boxGeometry /><meshStandardMaterial roughness={0.35} metalness={0.3} /></instancedMesh>
      <instancedMesh ref={cabins} args={[undefined, undefined, spots.length]} material={glazing}><boxGeometry /></instancedMesh>
      <mesh geometry={van.body} material={vanWhite} castShadow />
      <mesh geometry={van.dark} material={glazing} castShadow />
      <mesh geometry={van.wheels} material={rubber} />
    </group>
  );
}

function Fence({ radius }: { radius: number }) {
  const parts = useMemo(() => {
    const posts = new Steelwork();
    const count = Math.round((radius * Math.PI * 2) / 6);
    const gate = 40 / radius; // the crawlerway goes through here, at +z
    for (let i = 0; i < count; i += 1) {
      const a = (i / count) * Math.PI * 2;
      if (Math.abs(a - Math.PI / 2) < gate) continue;
      posts.beam([Math.cos(a) * radius, 0, Math.sin(a) * radius], [Math.cos(a) * radius, 2.9, Math.sin(a) * radius], 0.1);
    }
    const start = Math.PI / 2 + gate;
    const mesh = new THREE.CylinderGeometry(radius, radius, 2.5, 200, 1, true, Math.PI / 2 - start - (Math.PI * 2 - gate * 2), Math.PI * 2 - gate * 2);
    mesh.translate(0, 1.35, 0);
    return { posts: posts.build(), mesh };
  }, [radius]);
  useEffect(() => () => { parts.posts.dispose(); parts.mesh.dispose(); }, [parts]);
  return (
    <group>
      <mesh geometry={parts.posts} material={galvanised} />
      <mesh geometry={parts.mesh}><meshStandardMaterial color="#9aa3a8" transparent opacity={0.16} roughness={0.6} metalness={0.4} side={THREE.DoubleSide} depthWrite={false} /></mesh>
    </group>
  );
}

// The Vehicle Assembly Building and the launch control centre, about 5 km from Pad 39B.
function AssemblyBuilding() {
  const g = useBuilt(() => {
    const walls = new Steelwork().block(-79, 79, 0, 160, -109, 109).block(120, 180, 0, 24, -207, -92);
    const doors = new Steelwork().block(79, 80.4, 0, 139, -66, -44).block(79, 80.4, 0, 139, 44, 66);
    return { walls: walls.build(), doors: doors.build() };
  });
  return (
    <group position={[-2960, 0, 4570]}>
      <mesh geometry={g.walls} material={cladding} />
      <mesh geometry={g.doors} material={steelDark} />
    </group>
  );
}

function Surroundings({ siteId }: { siteId: LaunchSiteId }) {
  const [viewX, , viewZ] = LAUNCH_LOOKS[siteId].ground;
  const g = useBuilt(() => buildSite(Math.atan2(viewZ, viewX)));
  const { wires } = useBuilt(buildWires);
  return (
    <group>
      <mesh geometry={g.pale} material={paintWhite} castShadow receiveShadow />
      <mesh geometry={g.grey} material={steelGrey} castShadow />
      <mesh geometry={g.thin} material={galvanised} castShadow />
      <mesh geometry={g.dark} material={steelDark} castShadow receiveShadow />
      <mesh geometry={g.walls} material={cladding} castShadow receiveShadow />
      <mesh geometry={g.windows} material={glazing} />
      <mesh geometry={g.lights} material={lamp} />
      <lineSegments geometry={wires}><lineBasicMaterial color="#5d646b" transparent opacity={0.55} /></lineSegments>
      <Fence radius={LAUNCH_LOOKS[siteId].clearing * FENCE_RADIUS} />
      <Vehicles />
      {siteId === 'kennedy' && <AssemblyBuilding />}
    </group>
  );
}

export function LaunchPad({ story, siteId, small }: { story: Signal; siteId: LaunchSiteId; small: boolean }) {
  return (
    <group>
      <Hardstand siteId={siteId} />
      <MobileLauncher story={story} small={small} />
      <Surroundings siteId={siteId} />
    </group>
  );
}
