import * as THREE from 'three';

// People: the crew on the launch pad and on Mars. A body is described as a few dozen rounded limbs that melt into each
// other, a skin is laid over them once when the scene loads, and bones move it. That gives cloth
// that bends at the knees and elbows without any downloaded model. MODELLED, nobody in particular.

export type Outfit = 'flight' | 'surface' | 'closeoutA' | 'closeoutB';
// Both suits hold pressure: thick cloth, helmet, heavy boots.
export const pressurised = (outfit: Outfit) => outfit === 'flight' || outfit === 'surface';
type V3 = [number, number, number];

// The arms are modelled held out from the body, so that sleeves and chest never melt together.
const OUT = (38 * Math.PI) / 180;
const ARM_DIR: V3 = [Math.sin(OUT), -Math.cos(OUT), 0];
const along = (from: V3, dir: V3, length: number): V3 => [from[0] + dir[0] * length, from[1] + dir[1] * length, from[2] + dir[2] * length];
const SHOULDER: V3 = [0.2, 1.41, -0.005];
const ELBOW = along(SHOULDER, ARM_DIR, 0.285);
const WRIST = along(ELBOW, ARM_DIR, 0.255);
export const FINGERS = along(WRIST, ARM_DIR, 0.16);
export const THIGH = 0.42;
export const SHIN = 0.415;
export const ANKLE = 0.085;
const HIP: V3 = [0.1, ANKLE + SHIN + THIGH, 0];
const KNEE: V3 = [0.112, ANKLE + SHIN, 0.01];
const FOOT: V3 = [0.12, ANKLE, -0.015];

export const BONES = { hips: 0, spine: 1, chest: 2, head: 3, armL: 4, foreL: 5, handL: 6, armR: 7, foreR: 8, handR: 9, legL: 10, shinL: 11, footL: 12, legR: 13, shinR: 14, footR: 15 } as const;
const flip = ([x, y, z]: V3): V3 => [-x, y, z];
const JOINTS: { at: V3; parent: number }[] = [
  { at: [0, 0.94, 0], parent: -1 }, { at: [0, 1.1, 0], parent: 0 }, { at: [0, 1.28, 0], parent: 1 }, { at: [0, 1.52, 0], parent: 2 },
  { at: SHOULDER, parent: 2 }, { at: ELBOW, parent: 4 }, { at: WRIST, parent: 5 },
  { at: flip(SHOULDER), parent: 2 }, { at: flip(ELBOW), parent: 7 }, { at: flip(WRIST), parent: 8 },
  { at: HIP, parent: 0 }, { at: KNEE, parent: 10 }, { at: FOOT, parent: 11 },
  { at: flip(HIP), parent: 0 }, { at: flip(KNEE), parent: 13 }, { at: flip(FOOT), parent: 14 },
];

type Tint = 'suit' | 'glove' | 'boot' | 'pack' | 'supply' | 'helmet' | 'ring' | 'skin' | 'cap' | 'gear';
interface Limb { a: V3; b: V3; ra: number; rb: number; bone: number; tint: Tint; squash?: V3; melt?: number }

function limbs(outfit: Outfit): Limb[] {
  const flight = pressurised(outfit);
  const surface = outfit === 'surface';
  const bulk = surface ? 1.36 : flight ? 1.12 : 1;
  const list: Limb[] = [
    { a: [-0.045, 0.93, -0.005], b: [0.045, 0.93, -0.005], ra: 0.135 * bulk, rb: 0.135 * bulk, bone: 0, tint: 'suit', melt: 0.05 },
    { a: [0, 0.97, 0], b: [0, 1.12, 0.005], ra: 0.147 * bulk, rb: 0.142 * bulk, bone: 1, tint: 'suit', squash: [0.92, 1, 1.18], melt: 0.06 },
    { a: [0, 1.17, 0], b: [0, 1.33, 0], ra: 0.156 * bulk, rb: 0.168 * bulk, bone: 2, tint: 'suit', squash: [0.88, 1, 1.24], melt: 0.06 },
    { a: [-0.14, 1.405, -0.012], b: [0.14, 1.405, -0.012], ra: 0.078 * bulk, rb: 0.078 * bulk, bone: 2, tint: 'suit', melt: 0.06 },
  ];
  const both = (limb: Limb, bone: number) => { list.push(limb, { ...limb, a: flip(limb.a), b: flip(limb.b), bone }); };
  both({ a: SHOULDER, b: ELBOW, ra: 0.071 * bulk, rb: 0.056 * bulk, bone: 4, tint: 'suit', melt: 0.035 }, 7);
  both({ a: ELBOW, b: along(WRIST, ARM_DIR, -0.015), ra: 0.057 * bulk, rb: 0.043 * bulk, bone: 5, tint: 'suit', melt: 0.025 }, 8);
  const palm = along(WRIST, ARM_DIR, 0.075);
  both({ a: along(WRIST, ARM_DIR, -0.02), b: palm, ra: surface ? 0.062 : flight ? 0.05 : 0.034, rb: surface ? 0.052 : 0.043, bone: 6, tint: 'glove', squash: [1, 1, 1.15], melt: 0.012 }, 9);
  both({ a: palm, b: FINGERS, ra: 0.041, rb: 0.026, bone: 6, tint: 'glove', squash: [1.25, 1.25, 0.95], melt: 0.012 }, 9);
  both({ a: along(palm, ARM_DIR, -0.03), b: [palm[0] - 0.012, palm[1] - 0.045, palm[2] + 0.058], ra: 0.02, rb: 0.015, bone: 6, tint: 'glove', melt: 0.012 }, 9);
  both({ a: HIP, b: KNEE, ra: 0.095 * bulk, rb: 0.066 * bulk, bone: 10, tint: 'suit', melt: 0.035 }, 13);
  both({ a: KNEE, b: [FOOT[0], FOOT[1] + 0.09, FOOT[2]], ra: 0.068 * bulk, rb: 0.055 * bulk, bone: 11, tint: 'suit', melt: 0.03 }, 14);
  both({ a: [FOOT[0], FOOT[1] + (flight ? 0.13 : 0.05), FOOT[2]], b: [FOOT[0], 0.07, FOOT[2]], ra: surface ? 0.088 : flight ? 0.068 : 0.052, rb: surface ? 0.074 : 0.056, bone: 12, tint: 'boot', melt: 0.02 }, 15);
  both({ a: [FOOT[0], 0.047, -0.055], b: [FOOT[0] + 0.012, 0.036, 0.155], ra: surface ? 0.066 : 0.05, rb: surface ? 0.056 : 0.042, bone: 12, tint: 'boot', melt: 0.03 }, 15);
  if (flight) {
    list.push({ a: [0, 1.4, 0], b: [0, 1.5, 0.004], ra: 0.1, rb: 0.096, bone: 2, tint: 'suit', melt: 0.05 });
    list.push({ a: [-0.012, 1.665, 0.006], b: [0.012, 1.665, 0.006], ra: 0.142, rb: 0.142, bone: 3, tint: 'helmet', squash: [1.02, 0.93, 0.95], melt: 0.004 });
    if (surface) {
      // Air, water, power and radio on the back; the controls on the chest; the ring the helmet locks in.
      list.push({ a: [0, 1.1, -0.275], b: [0, 1.46, -0.275], ra: 0.168, rb: 0.16, bone: 2, tint: 'supply', squash: [0.8, 1, 1.32], melt: 0.012 });
      list.push({ a: [-0.055, 1.27, 0.195], b: [0.055, 1.27, 0.195], ra: 0.062, rb: 0.062, bone: 2, tint: 'pack', squash: [1, 1, 1.5], melt: 0.01 });
      list.push({ a: [0, 1.505, 0.002], b: [0, 1.53, 0.002], ra: 0.135, rb: 0.135, bone: 2, tint: 'ring', squash: [1, 1.6, 1], melt: 0.01 });
      return list;
    }
    both({ a: [0.115, 1.33, 0.105], b: [0.125, 1.2, 0.1], ra: 0.05, rb: 0.048, bone: 2, tint: 'pack', squash: [1, 1, 1.25], melt: 0.008 }, 2);
    both({ a: [0.158, 0.76, 0.03], b: [0.158, 0.66, 0.035], ra: 0.05, rb: 0.048, bone: 10, tint: 'suit', squash: [1.25, 1, 1], melt: 0.02 }, 13);
  } else {
    list.push({ a: [0, 1.4, 0], b: [0, 1.56, 0.012], ra: 0.058, rb: 0.052, bone: 3, tint: 'skin', melt: 0.03 });
    list.push({ a: [0, 1.665, -0.008], b: [0, 1.68, 0], ra: 0.088, rb: 0.088, bone: 3, tint: 'skin', squash: [1.14, 0.88, 0.95], melt: 0.03 });
    list.push({ a: [0, 1.595, 0.03], b: [0, 1.61, 0.028], ra: 0.052, rb: 0.058, bone: 3, tint: 'skin', squash: [1.02, 1, 0.95], melt: 0.03 });
    list.push({ a: [0, 1.665, 0.088], b: [0, 1.634, 0.103], ra: 0.009, rb: 0.0145, bone: 3, tint: 'skin', melt: 0.018 });
    both({ a: [0.08, 1.66, -0.004], b: [0.08, 1.636, 0.002], ra: 0.017, rb: 0.012, bone: 3, tint: 'skin', squash: [1.8, 1, 1], melt: 0.012 }, 3);
    list.push({ a: [0, 1.715, -0.012], b: [0, 1.722, 0], ra: 0.09, rb: 0.09, bone: 3, tint: 'cap', squash: [1.05, 1.18, 0.9], melt: 0.004 });
    list.push({ a: [-0.03, 1.703, 0.125], b: [0.03, 1.703, 0.125], ra: 0.05, rb: 0.05, bone: 3, tint: 'cap', squash: [1, 5, 1], melt: 0.012 });
    both({ a: [0.094, 1.655, 0], b: [0.098, 1.655, 0], ra: 0.03, rb: 0.028, bone: 3, tint: 'gear', melt: 0.004 }, 3);
    list.push({ a: [0.094, 1.63, 0.02], b: [0.03, 1.585, 0.1], ra: 0.005, rb: 0.007, bone: 3, tint: 'gear', melt: 0.002 });
    list.push({ a: [0, 1.42, -0.01], b: [0, 1.455, -0.005], ra: 0.082, rb: 0.07, bone: 2, tint: 'suit', melt: 0.03 });
  }
  return list;
}

// The numbers of a limb that do not change from point to point: squashed end, axis, 1 / length².
const measured = new WeakMap<Limb, Float64Array>();
function measure(l: Limb) {
  let m = measured.get(l);
  if (m) return m;
  const [sx, sy, sz] = l.squash ?? [1, 1, 1];
  const ax = l.a[0] * sx; const ay = l.a[1] * sy; const az = l.a[2] * sz;
  const bx = l.b[0] * sx - ax; const by = l.b[1] * sy - ay; const bz = l.b[2] * sz - az;
  m = Float64Array.of(sx, sy, sz, ax, ay, az, bx, by, bz, 1 / (bx * bx + by * by + bz * bz || 1), 1 / Math.max(sx, sy, sz));
  measured.set(l, m);
  return m;
}

function limbDistance(l: Limb, x: number, y: number, z: number) {
  const m = measure(l);
  const px = x * m[0] - m[3]; const py = y * m[1] - m[4]; const pz = z * m[2] - m[5];
  const t = Math.min(1, Math.max(0, (px * m[6] + py * m[7] + pz * m[8]) * m[9]));
  const dx = px - m[6] * t; const dy = py - m[7] * t; const dz = pz - m[8] * t;
  return (Math.sqrt(dx * dx + dy * dy + dz * dz) - (l.ra + (l.rb - l.ra) * t)) * m[10];
}

const FOLDS: [V3, number, number][] = [[ELBOW, 0.08, 1], [flip(ELBOW), 0.08, 1], [KNEE, 0.11, 1], [flip(KNEE), 0.11, 1], [[0, 1.06, 0], 0.09, 0.8], [HIP, 0.09, 0.8], [flip(HIP), 0.09, 0.8], [[0.12, 0.2, 0], 0.09, 1], [[-0.12, 0.2, 0], 0.09, 1], [SHOULDER, 0.09, 0.5], [flip(SHOULDER), 0.09, 0.5]];

// Distance to the skin, folds of the cloth included.
function bodyDistance(parts: Limb[], x: number, y: number, z: number, flight: boolean) {
  let d = 1e3;
  let nearest = 1e3;
  let cloth = 1;
  for (const l of parts) {
    const v = limbDistance(l, x, y, z);
    if (v < nearest) { nearest = v; cloth = l.tint === 'suit' ? 1 : 0; }
    const k = l.melt ?? 0.02;
    const h = Math.max(k - Math.abs(d - v), 0) / k;
    d = Math.min(d, v) - h * h * k * 0.25;
  }
  if (cloth && Math.abs(d) < 0.03) {
    let fold = 0.2;
    for (const [at, reach, amount] of FOLDS) { const r = Math.hypot(x - at[0], y - at[1], z - at[2]) / reach; if (r < 2.4) fold += Math.exp(-r * r) * amount; }
    const wave = Math.sin(y * 84 + 3.2 * Math.sin(x * 21 + z * 16)) * 0.6 + Math.sin(y * 47 - x * 33 + z * 41 + 2 * Math.sin(y * 13)) * 0.5;
    d += wave * fold * (flight ? 0.0042 : 0.0034);
  }
  return Math.max(d, -y); // flat soles
}

// ---------- skin ----------

function colourAt(out: number[], outfit: Outfit, tint: Tint, x: number, y: number, z: number) {
  const flight = outfit === 'flight';
  const put = (r: number, g: number, b: number) => { out.push(r, g, b); };
  const ax = Math.abs(x);
  const dark: V3 = [0.03, 0.034, 0.045];
  if (outfit === 'surface') {
    // White against the heat, orange bands to tell people apart, and dust that climbs from the boots.
    const stain = Math.max(0, Math.min(0.72, (0.62 - y) * 0.95)) * (0.75 + 0.25 * Math.sin(x * 61 + y * 43) * Math.sin(z * 57 + y * 29));
    const wear = (r: number, g: number, b: number) => put(r + (0.33 - r) * stain, g + (0.195 - g) * stain, b + (0.10 - b) * stain);
    const down = (ax - SHOULDER[0]) * ARM_DIR[0] + (y - SHOULDER[1]) * ARM_DIR[1];
    if (tint === 'suit') {
      if ((ax > 0.25 && down > 0.15 && down < 0.19) || (y > 0.70 && y < 0.74 && ax < 0.26)) return wear(0.62, 0.17, 0.035);
      if (ax < 0.17 && Math.abs(y - 1.05) < 0.016) return wear(0.28, 0.28, 0.28);
      return wear(0.77, 0.755, 0.71);
    }
    if (tint === 'glove') return down > 0.6 ? wear(0.16, 0.16, 0.17) : wear(0.62, 0.61, 0.58);
    if (tint === 'boot') return y < 0.03 ? put(0.05, 0.045, 0.04) : wear(0.55, 0.54, 0.51);
    if (tint === 'supply') return Math.abs(y - 1.3) < 0.007 || Math.abs(ax - 0.075) < 0.005 ? put(0.2, 0.2, 0.2) : y < 1.0 ? put(0.3, 0.3, 0.3) : wear(0.70, 0.69, 0.65);
    if (tint === 'pack') return z > 0.232 ? put(...dark) : wear(0.5, 0.5, 0.49);
    if (tint === 'ring') return put(0.42, 0.43, 0.44);
    return wear(0.8, 0.79, 0.75);
  }
  if (tint === 'suit') {
    const base: V3 = flight ? [0.72, 0.135, 0.016] : [0.74, 0.73, 0.69];
    if (flight) {
      // Belt, harness, knee pads, silver bands, a mission patch and the zip.
      if (Math.abs(y - 1.035) < 0.02 && ax < 0.2) return put(...dark);
      if (ax > 0.052 && ax < 0.086 && y > 1.05 && y < 1.43) return put(...dark);
      if (ax < 0.007 && z > 0.05 && y > 0.98 && y < 1.44) return put(0.1, 0.1, 0.1);
      const down = (ax - SHOULDER[0]) * ARM_DIR[0] + (y - SHOULDER[1]) * ARM_DIR[1];
      if (ax > 0.24 && down > 0.17 && down < 0.2) return put(0.55, 0.56, 0.58);
      if (ax > 0.22 && Math.hypot(down - 0.09, z) < 0.034) return Math.hypot(down - 0.09, z) < 0.025 ? put(0.05, 0.12, 0.36) : put(0.75, 0.74, 0.7);
      if (y < 0.36 && y > 0.325) return put(0.55, 0.56, 0.58);
      if (y > 0.43 && y < 0.57 && z > 0.035 && ax < 0.2) return put(0.45, 0.085, 0.014);
      if (y > 1.47) return put(0.09, 0.1, 0.115);
    } else {
      if (Math.abs(y - 1.02) < 0.017 && ax < 0.2) return put(...dark);
      if (ax > 0.075 && ax < 0.1 && y > 1.03 && y < 1.44) return put(...dark);
      if (ax < 0.006 && z > 0.05 && y > 0.95 && y < 1.44) return put(0.3, 0.3, 0.3);
      if (x > 0.03 && x < 0.07 && y > 1.27 && y < 1.33 && z > 0.05) return put(0.45, 0.09, 0.02);
      if (z < -0.06 && y > 1.2 && y < 1.36 && ax < 0.07) return put(0.05, 0.12, 0.3);
    }
    return put(...base);
  }
  if (tint === 'glove') return flight ? put(0.035, 0.04, 0.05) : put(0.06, 0.16, 0.36);
  if (tint === 'boot') return y < 0.022 ? put(0.012, 0.012, 0.012) : put(0.028, 0.028, 0.03);
  if (tint === 'pack') return put(0.045, 0.05, 0.06);
  if (tint === 'helmet') return y < 1.575 ? put(0.2, 0.21, 0.22) : put(0.8, 0.79, 0.75);
  if (tint === 'cap') return z > 0.09 ? put(0.04, 0.09, 0.22) : y < 1.7 && z < 0.07 ? put(0.04, 0.03, 0.022) : put(0.74, 0.73, 0.7);
  if (tint === 'gear') return put(0.02, 0.021, 0.024);
  // Skin and hair.
  const tone: V3 = outfit === 'closeoutA' ? [0.36, 0.185, 0.105] : [0.56, 0.33, 0.215];
  const hair: V3 = outfit === 'closeoutA' ? [0.012, 0.01, 0.009] : [0.05, 0.026, 0.014];
  if (y > 1.6 && (z < -0.02 || (y > 1.69 && z < 0.06))) return put(...hair);
  if (z > 0.07 && Math.hypot((ax - 0.031) * 1, (y - 1.662) * 1.8) < 0.0135) return put(0.03, 0.022, 0.018);
  if (z > 0.07 && ax > 0.014 && ax < 0.047 && Math.abs(y - 1.684) < 0.0045) return put(...hair);
  if (z > 0.07 && ax < 0.022 && Math.abs(y - 1.6) < 0.005) return put(tone[0] * 0.72, tone[1] * 0.46, tone[2] * 0.48);
  return put(...tone);
}

// Naive surface nets over a grid. Blocks far from the skin are skipped, so this takes a few
// hundredths of a second per body.
export function buildBody(outfit: Outfit, step: number) {
  const body = limbs(outfit);
  const flight = pressurised(outfit);
  const wide = outfit === 'surface'; // room for the pack on the back
  const min: V3 = wide ? [-0.8, -0.03, -0.46] : [-0.74, -0.03, -0.26];
  const cells = [(wide ? 1.6 : 1.48), 1.9, (wide ? 0.78 : 0.54)].map((size) => Math.ceil(size / step / 4) * 4);
  const [nx, ny, nz] = cells.map((n) => n + 1);
  const at = (i: number, j: number, k: number) => i + nx * (j + ny * k);
  const field = new Float32Array(nx * ny * nz).fill(1);
  const known = new Uint8Array(nx * ny * nz);
  // Blocks that the skin runs through, each with the limbs near enough to shape it.
  const live: [number, number, number, Limb[]][] = [];
  const reach = step * 2 * Math.sqrt(3) * 1.25 + 0.012;
  for (let bk = 0; bk < cells[2]; bk += 4) for (let bj = 0; bj < cells[1]; bj += 4) for (let bi = 0; bi < cells[0]; bi += 4) {
    const cx = min[0] + (bi + 2) * step; const cy = min[1] + (bj + 2) * step; const cz = min[2] + (bk + 2) * step;
    const d = bodyDistance(body, cx, cy, cz, flight);
    const near = Math.abs(d) < reach;
    let parts = body;
    if (near) {
      const away = body.map((l) => limbDistance(l, cx, cy, cz));
      const limit = Math.min(...away) + 2 * reach + 0.1;
      parts = body.filter((_, n) => away[n] < limit);
      live.push([bi, bj, bk, parts]);
    }
    for (let k = bk; k <= bk + 4; k += 1) for (let j = bj; j <= bj + 4; j += 1) for (let i = bi; i <= bi + 4; i += 1) {
      const n = at(i, j, k);
      if (known[n] === 2) continue;
      if (near) { field[n] = bodyDistance(parts, min[0] + i * step, min[1] + j * step, min[2] + k * step, flight); known[n] = 2; } else if (!known[n]) { field[n] = d; known[n] = 1; }
    }
  }
  const vertex = new Int32Array(nx * ny * nz).fill(-1);
  const positions: number[] = [];
  const normals: number[] = [];
  const colours: number[] = [];
  const skinIndex: number[] = [];
  const skinWeight: number[] = [];
  const index: number[] = [];
  const corner = new Float32Array(8);
  const weight = new Float32Array(JOINTS.length);
  for (const [bi, bj, bk, parts] of live) for (let k = bk; k < bk + 4; k += 1) for (let j = bj; j < bj + 4; j += 1) for (let i = bi; i < bi + 4; i += 1) {
    let mask = 0;
    for (let c = 0; c < 8; c += 1) { corner[c] = field[at(i + (c & 1), j + ((c >> 1) & 1), k + (c >> 2))]; if (corner[c] < 0) mask |= 1 << c; }
    if (mask === 0 || mask === 255) continue;
    let x = 0; let y = 0; let z = 0; let count = 0;
    for (let c = 0; c < 8; c += 1) for (const axis of [1, 2, 4]) {
      if (c & axis) continue;
      const e = c | axis;
      if (((mask >> c) & 1) === ((mask >> e) & 1)) continue;
      const t = corner[c] / (corner[c] - corner[e]);
      x += (c & 1) + (axis === 1 ? t : 0); y += ((c >> 1) & 1) + (axis === 2 ? t : 0); z += (c >> 2) + (axis === 4 ? t : 0);
      count += 1;
    }
    const px = min[0] + (i + x / count) * step;
    const py = min[1] + (j + y / count) * step;
    const pz = min[2] + (k + z / count) * step;
    vertex[at(i, j, k)] = positions.length / 3;
    positions.push(px, py, pz);
    const e = 0.004;
    const gx = bodyDistance(parts, px + e, py, pz, flight) - bodyDistance(parts, px - e, py, pz, flight);
    const gy = bodyDistance(parts, px, py + e, pz, flight) - bodyDistance(parts, px, py - e, pz, flight);
    const gz = bodyDistance(parts, px, py, pz + e, flight) - bodyDistance(parts, px, py, pz - e, flight);
    const gl = Math.hypot(gx, gy, gz) || 1;
    normals.push(gx / gl, gy / gl, gz / gl);
    // Skin follows the bones of the limbs next to it.
    weight.fill(0);
    let nearest = 1e3;
    let tint: Tint = 'suit';
    for (const l of parts) { const d = limbDistance(l, px, py, pz); if (d < nearest) { nearest = d; tint = l.tint; } }
    for (const l of parts) { const d = limbDistance(l, px, py, pz) - nearest; if (d < 0.09) weight[l.bone] = Math.max(weight[l.bone], Math.exp(-d * 52)); }
    colourAt(colours, outfit, tint, px, py, pz);
    const best = [0, 0, 0, 0];
    const share = [0, 0, 0, 0];
    for (let b = 0; b < weight.length; b += 1) for (let s = 0; s < 4; s += 1) if (weight[b] > share[s]) { for (let r = 3; r > s; r -= 1) { share[r] = share[r - 1]; best[r] = best[r - 1]; } share[s] = weight[b]; best[s] = b; break; }
    const sum = share[0] + share[1] + share[2] + share[3] || 1;
    skinIndex.push(...best);
    skinWeight.push(...share.map((v) => v / sum));
  }
  // One quad for every grid edge that crosses the skin.
  const quad = (a: number, b: number, c: number, d: number, turn: boolean) => { if (a < 0 || b < 0 || c < 0 || d < 0) return; if (turn) index.push(a, b, c, a, c, d); else index.push(a, c, b, a, d, c); };
  for (const [bi, bj, bk] of live) for (let k = bk; k < bk + 4; k += 1) for (let j = bj; j < bj + 4; j += 1) for (let i = bi; i < bi + 4; i += 1) {
    const inside = field[at(i, j, k)] < 0;
    if (j > 0 && k > 0 && inside !== field[at(i + 1, j, k)] < 0) quad(vertex[at(i, j - 1, k - 1)], vertex[at(i, j, k - 1)], vertex[at(i, j, k)], vertex[at(i, j - 1, k)], inside);
    if (i > 0 && k > 0 && inside !== field[at(i, j + 1, k)] < 0) quad(vertex[at(i - 1, j, k - 1)], vertex[at(i - 1, j, k)], vertex[at(i, j, k)], vertex[at(i, j, k - 1)], inside);
    if (i > 0 && j > 0 && inside !== field[at(i, j, k + 1)] < 0) quad(vertex[at(i - 1, j - 1, k)], vertex[at(i, j - 1, k)], vertex[at(i, j, k)], vertex[at(i - 1, j, k)], inside);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colours, 3));
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
  geometry.setIndex(index);
  return geometry;
}

// A fresh set of bones in the pose the body was modelled in.
export function createBones() {
  const bones = JOINTS.map(() => new THREE.Bone());
  JOINTS.forEach(({ at, parent }, i) => {
    const from = parent < 0 ? [0, 0, 0] : JOINTS[parent].at;
    bones[i].position.set(at[0] - from[0], at[1] - from[1], at[2] - from[2]);
    if (parent >= 0) bones[parent].add(bones[i]);
  });
  return bones;
}

// Axis each elbow bends about, for arms that are modelled held outward.
export const ELBOW_AXIS_L = new THREE.Vector3(ARM_DIR[1], -ARM_DIR[0], 0).normalize();
export const ELBOW_AXIS_R = new THREE.Vector3(ARM_DIR[1], ARM_DIR[0], 0).normalize();
export const ARMS_OUT = OUT;
