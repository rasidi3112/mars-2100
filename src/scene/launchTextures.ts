import * as THREE from 'three';
import type { PlantKind } from './launchLook';

// Textures drawn by code when the launch scene starts: tileable noise, a patch of tree crowns seen
// from above, and the ground plan of the pad (roads, concrete, crawlerway). They carry the detail
// that satellite pictures, at 10 m per pixel, cannot hold.

export function seeded(seed: number) {
  let value = seed;
  return () => { value = (value * 16807) % 2147483647; return (value - 1) / 2147483646; };
}

const fade = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

// Adds one octave of tileable value noise to `out`.
function addValueNoise(out: Float32Array, size: number, cells: number, amount: number, random: () => number) {
  const lattice = Float32Array.from({ length: cells * cells }, random);
  const index = new Int32Array(size);
  const next = new Int32Array(size);
  const blend = new Float32Array(size);
  for (let i = 0; i < size; i += 1) {
    const p = (i / size) * cells;
    index[i] = Math.floor(p);
    next[i] = (index[i] + 1) % cells;
    blend[i] = fade(p - index[i]);
  }
  for (let y = 0; y < size; y += 1) {
    const a = index[y] * cells;
    const b = next[y] * cells;
    const fy = blend[y];
    const row = y * size;
    for (let x = 0; x < size; x += 1) {
      const fx = blend[x];
      const top = lattice[a + index[x]] * (1 - fx) + lattice[a + next[x]] * fx;
      const low = lattice[b + index[x]] * (1 - fx) + lattice[b + next[x]] * fx;
      out[row + x] += (top * (1 - fy) + low * fy) * amount;
    }
  }
}

// Adds one octave of round cells: 1 in the middle of a cell, 0 at its edge. `dome` rounds their
// tops off, for shapes that are stepped over and must not have sharp peaks.
function addCells(out: Float32Array, size: number, cells: number, amount: number, random: () => number, dome = false) {
  const px = Float32Array.from({ length: cells * cells }, random);
  const py = Float32Array.from({ length: cells * cells }, random);
  for (let y = 0; y < size; y += 1) {
    const v = (y / size) * cells;
    const cy = Math.floor(v);
    for (let x = 0; x < size; x += 1) {
      const u = (x / size) * cells;
      const cx = Math.floor(u);
      let best = 2;
      for (let j = -1; j <= 1; j += 1) {
        const wy = ((cy + j + cells) % cells) * cells;
        for (let i = -1; i <= 1; i += 1) {
          const k = wy + ((cx + i + cells) % cells);
          const dx = cx + i + px[k] - u;
          const dy = cy + j + py[k] - v;
          const d = dx * dx + dy * dy;
          if (d < best) best = d;
        }
      }
      out[y * size + x] += (1 - Math.min(1, dome ? best : Math.sqrt(best))) * amount;
    }
  }
}

function normalise(values: Float32Array) {
  let low = Infinity;
  let high = -Infinity;
  for (const v of values) { if (v < low) low = v; if (v > high) high = v; }
  const scale = 1 / (high - low || 1);
  for (let i = 0; i < values.length; i += 1) values[i] = (values[i] - low) * scale;
  return values;
}

function pack(size: number, channels: Float32Array[]) {
  const data = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i += 1) for (let c = 0; c < 4; c += 1) data[i * 4 + c] = Math.max(0, Math.min(255, Math.round(channels[c][i] * 255)));
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}

// Red and green: two independent soft noises. Blue: billows, for clouds. Alpha: fine grain.
export function createNoiseTexture(size: number) {
  const random = seeded(20260718);
  const soft = new Float32Array(size * size);
  const other = new Float32Array(size * size);
  const billow = new Float32Array(size * size);
  const grain = new Float32Array(size * size);
  for (let octave = 0, cells = 4, amount = 1; octave < 6; octave += 1, cells *= 2, amount *= 0.52) addValueNoise(soft, size, cells, amount, random);
  for (let octave = 0, cells = 7, amount = 1; octave < 5; octave += 1, cells *= 2, amount *= 0.56) addValueNoise(other, size, cells, amount, random);
  for (const [cells, amount] of [[6, 1], [13, 0.5], [27, 0.26]] as const) addCells(billow, size, cells, amount, random);
  addValueNoise(grain, size, 48, 0.8, random);
  addValueNoise(grain, size, 111, 0.7, random);
  addValueNoise(grain, size, 233, 0.6, random);
  return pack(size, [normalise(soft), normalise(other), normalise(billow), normalise(grain)]);
}

// Clouds from above. Red: heaps, big enough for the shader to step over without missing one.
// Green: broad fields of thicker and thinner cloud. Blue: the cauliflower detail on their surface.
export function createCloudTexture(size: number) {
  const random = seeded(77003);
  const heaps = new Float32Array(size * size);
  const fields = new Float32Array(size * size);
  const puffs = new Float32Array(size * size);
  const curls = new Float32Array(size * size);
  addValueNoise(heaps, size, 5, 1, random);
  addValueNoise(heaps, size, 11, 0.62, random);
  normalise(heaps);
  addCells(puffs, size, 11, 1, random, true);
  addCells(puffs, size, 23, 0.42, random, true);
  normalise(puffs);
  addCells(curls, size, 34, 1, random);
  addCells(curls, size, 71, 0.6, random);
  addCells(curls, size, 139, 0.35, random);
  normalise(curls);
  addValueNoise(fields, size, 3, 1, random);
  addValueNoise(fields, size, 7, 0.5, random);
  addValueNoise(fields, size, 15, 0.25, random);
  for (let i = 0; i < heaps.length; i += 1) heaps[i] = heaps[i] * 0.62 + puffs[i] * 0.38;
  return pack(size, [normalise(heaps), normalise(fields), curls, curls]);
}

// Tree crowns from above, as two surfaces: a ray can pass under a crown and reach the ground.
// Red: top of the leaves. Green: a number per tree, for its tint and for thinning the forest out.
// Blue: underside of the crown. Alpha: tufts and bushes between the trees.
export function createCanopyTexture(size: number, kind: PlantKind) {
  const random = seeded(4099);
  const top = new Float32Array(size * size);
  const under = new Float32Array(size * size);
  const identity = new Float32Array(size * size);
  const tufts = new Float32Array(size * size);
  const leaves = new Float32Array(size * size);
  addValueNoise(leaves, size, 32, 0.7, random);
  addValueNoise(leaves, size, 71, 0.8, random);
  addValueNoise(leaves, size, 149, 0.9, random);
  normalise(leaves);
  addCells(tufts, size, 34, 1, random);
  addCells(tufts, size, 71, 0.6, random);
  normalise(tufts);
  const scale = size / 512;
  const palms = kind === 'palms';
  // Where the crown starts, as a share of the tree's height.
  const hem = { savanna: 0.46, rainforest: 0.42, scrub: 0.1, palms: 0.8 }[kind];
  const count = { savanna: 430, rainforest: 640, scrub: 620, palms: 420 }[kind];
  for (let i = 0; i < count; i += 1) {
    const cx = random() * size;
    const cy = random() * size;
    const radius = (palms ? 15 + random() * 6 : 8 + random() ** 1.7 * 16) * scale;
    const height = palms ? 0.62 + random() * 0.38 : 0.5 + (radius / (24 * scale)) * 0.36 + random() * 0.14;
    const id = random();
    const lobes = palms ? 5 + Math.floor(random() * 2) : 3 + Math.floor(random() * 4);
    const twist = random() * Math.PI * 2;
    const reach = Math.ceil(radius * 1.15);
    for (let dy = -reach; dy <= reach; dy += 1) {
      const y = (Math.floor(cy) + dy + size) % size;
      for (let dx = -reach; dx <= reach; dx += 1) {
        const x = (Math.floor(cx) + dx + size) % size;
        const k = y * size + x;
        const distance = Math.hypot(dx, dy);
        const angle = Math.atan2(dy, dx);
        let h: number;
        let low: number;
        if (palms) {
          // A star of arching fronds.
          const d = distance / radius;
          if (d >= 1) continue;
          const frond = Math.abs(Math.sin((angle + twist + d * 0.35) * lobes));
          const width = (0.9 + 2.6 * (1 - d)) * scale / Math.max(distance * lobes, 1);
          if (distance > 2.4 * scale && frond > Math.min(1, width * 3.2)) continue;
          h = height * (1 - 0.34 * d * d);
          low = distance < 1.3 * scale ? 0 : h - 0.085;
        } else {
          const d = distance / (radius * (0.9 + 0.13 * Math.sin(angle * lobes + twist)));
          if (d >= 1) continue;
          const dome = Math.sqrt(1 - d * d);
          h = height * (hem + (1 - hem) * (0.25 + 0.75 * dome)) * (0.88 + 0.24 * leaves[k]);
          low = distance < 1.5 * scale ? 0 : height * hem * (1 - 0.35 * dome) * (0.9 + 0.2 * leaves[k]);
        }
        if (h > top[k]) { top[k] = h; identity[k] = id; under[k] = low; }
      }
    }
  }
  return pack(size, [top, identity, under, tufts]);
}

// ---------- ground plan ----------

// The plan is drawn as plain black-and-white shapes and then blurred. The shader cuts each shape
// where the blur crosses one half, which gives a sharp edge at any distance from a small picture.
export const PLAN_HALF = 1024; // metres from the pad to the edge of the plan

type Draw = (ctx: CanvasRenderingContext2D, m: (metres: number) => number) => void;

function drawShape(size: number, draw: Draw) {
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const out = new Float32Array(size * size);
  if (!ctx) return out;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  ctx.translate(size / 2, size / 2);
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = '#fff';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const unit = size / (PLAN_HALF * 2);
  draw(ctx, (metres) => metres * unit);
  const { data } = ctx.getImageData(0, 0, size, size);
  for (let i = 0; i < out.length; i += 1) out[i] = data[i * 4] / 255;
  return out;
}

function blur(values: Float32Array<ArrayBuffer>, size: number, radius: number, passes: number) {
  let from = values;
  let to = new Float32Array(values.length);
  const width = radius * 2 + 1;
  for (let pass = 0; pass < passes; pass += 1) {
    for (const horizontal of [true, false]) {
      const along = horizontal ? 1 : size;
      const across = horizontal ? size : 1;
      for (let a = 0; a < size; a += 1) {
        const start = a * across;
        let sum = 0;
        for (let b = -radius; b <= radius; b += 1) sum += from[start + Math.max(0, Math.min(size - 1, b)) * along];
        for (let b = 0; b < size; b += 1) {
          to[start + b * along] = sum / width;
          sum += from[start + Math.min(size - 1, b + radius + 1) * along] - from[start + Math.max(0, b - radius) * along];
        }
      }
      [from, to] = [to, from];
    }
  }
  return from;
}

// Concrete and gravel are the same at every site, so they are drawn once.
const shared = new Map<string, Float32Array>();
function once(name: string, build: () => Float32Array) {
  const known = shared.get(name) ?? build();
  shared.set(name, known);
  return known;
}

export interface SitePlan {
  // Distance the plants are kept from the pad, in metres.
  clearing: number;
  // Bearing of the sun in the pad's own frame (radians, from +x toward +z) and its height, for shadows.
  sun: THREE.Vector3;
  // Paved service road leaving the site: points in metres, x and z in the pad's frame.
  road: [number, number][];
  // Tall things that throw a shadow on the ground: x, z, width, height.
  shadows: [number, number, number, number][];
}

// Red: asphalt. Green: concrete. Blue: gravel. Alpha: shadow of the towers and tanks.
export function createPlanTexture(size: number, plan: SitePlan) {
  const path = (ctx: CanvasRenderingContext2D, m: (v: number) => number, points: [number, number][], width: number) => {
    ctx.lineWidth = m(width);
    ctx.beginPath();
    points.forEach(([x, z], i) => { if (i) ctx.lineTo(m(x), m(z)); else ctx.moveTo(m(x), m(z)); });
    ctx.stroke();
  };
  const asphalt = drawShape(size, (ctx, m) => {
    // Ring road, spokes to the tanks, and the road that leaves the site.
    ctx.lineWidth = m(9);
    ctx.beginPath(); ctx.arc(0, 0, m(302), 0, Math.PI * 2); ctx.stroke();
    ctx.lineWidth = m(7);
    ctx.beginPath(); ctx.arc(0, 0, m(plan.clearing - 14), 0, Math.PI * 2); ctx.stroke();
    path(ctx, m, [[214, -186], [262, -232], [300, -262]], 8);
    path(ctx, m, [[-214, -170], [-270, -214], [-322, -250]], 8);
    path(ctx, m, [[-178, 40], [-240, 66], [-302, 92]], 8);
    path(ctx, m, plan.road, 9);
    ctx.fillRect(m(-352), m(64), m(86), m(58)); // car park
  });
  const soft = Math.max(1, Math.round(size / 1024));
  const concrete = once(`concrete ${size}`, () => blur(drawShape(size, (ctx, m) => {
    ctx.beginPath();
    for (let i = 0; i < 8; i += 1) { const a = (i / 8) * Math.PI * 2 + Math.PI / 8; ctx.lineTo(m(Math.cos(a) * 196), m(Math.sin(a) * 196)); }
    ctx.fill();
    for (const [x, z, r] of [[285, -250, 30], [-300, -235, 30], [125, -150, 15], [165, -110, 14], [-190, -70, 14], [150, 150, 14]] as const) { ctx.beginPath(); ctx.arc(m(x), m(z), m(r), 0, Math.PI * 2); ctx.fill(); }
    ctx.fillRect(m(-352), m(132), m(96), m(62)); // yard of the support buildings
    ctx.fillRect(m(208), m(60), m(74), m(54));
  }), size, soft, 2));
  const gravel = once(`gravel ${size}`, () => blur(drawShape(size, (ctx, m) => {
    // Crawlerway: two tracks of river stone with grass between them.
    for (const x of [-13.5, 13.5]) path(ctx, m, [[x, 180], [x, PLAN_HALF + 40]], 12.5);
    ctx.lineWidth = m(16);
    ctx.beginPath(); ctx.arc(0, 0, m(222), 0, Math.PI * 2); ctx.stroke();
  }), size, soft, 2));
  const shadow = drawShape(size, (ctx, m) => {
    const flat = Math.hypot(plan.sun.x, plan.sun.z);
    const reach = flat / Math.max(plan.sun.y, 0.06);
    const dx = -plan.sun.x / (flat || 1);
    const dz = -plan.sun.z / (flat || 1);
    for (const [x, z, width, height] of plan.shadows) {
      const length = Math.min(height * reach, 900);
      ctx.lineWidth = m(width);
      ctx.lineCap = 'butt';
      ctx.beginPath(); ctx.moveTo(m(x), m(z)); ctx.lineTo(m(x + dx * length), m(z + dz * length)); ctx.stroke();
    }
  });
  const texture = pack(size, [blur(asphalt, size, soft, 2), concrete, gravel, blur(shadow, size, soft, 2)]);
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  return texture;
}
