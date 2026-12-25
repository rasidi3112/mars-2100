import * as THREE from 'three';

// What the ground looks like closer than any photograph from orbit can show: grains, small stones
// and clods on a square of soil that repeats. Drawn by code when the landing scene is prepared.
// MODELLED: sizes follow the usual rule that small stones are far more common than large ones.

const wrap = (v: number, n: number) => ((v % n) + n) % n;

function noise(out: Float32Array, size: number, cells: number, amount: number, random: () => number) {
  const lattice = Float32Array.from({ length: cells * cells }, random);
  const at = new Int32Array(size);
  const next = new Int32Array(size);
  const blend = new Float32Array(size);
  for (let i = 0; i < size; i += 1) {
    const p = (i / size) * cells;
    at[i] = Math.floor(p);
    next[i] = (at[i] + 1) % cells;
    const f = p - at[i];
    blend[i] = f * f * (3 - 2 * f);
  }
  for (let y = 0; y < size; y += 1) {
    const a = at[y] * cells;
    const b = next[y] * cells;
    for (let x = 0; x < size; x += 1) {
      const top = lattice[a + at[x]] + (lattice[a + next[x]] - lattice[a + at[x]]) * blend[x];
      const low = lattice[b + at[x]] + (lattice[b + next[x]] - lattice[b + at[x]]) * blend[x];
      out[y * size + x] += (top + (low - top) * blend[y] - 0.5) * amount;
    }
  }
}

// Red: how bright. Green and blue: which way the surface leans. Alpha: how open it lies to the sky.
export function createSoilTexture(size: number) {
  let seed = 48271;
  const random = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const height = new Float32Array(size * size);
  const tone = new Float32Array(size * size);
  const s = size / 1024;
  noise(height, size, 7, 7 * s, random);
  noise(height, size, 17, 3.4 * s, random);
  noise(height, size, 43, 1.7 * s, random);
  noise(height, size, 127, 1.1 * s, random);
  noise(height, size, Math.min(311, size >> 1), 0.8 * s, random);
  noise(tone, size, 5, 0.16, random);
  noise(tone, size, 13, 0.12, random);
  noise(tone, size, 61, 0.1, random);
  noise(tone, size, Math.min(379, size >> 1), 0.12, random);
  const ground = height.slice();
  // Stones, small to large so that large ones lie on top.
  const stones = Array.from({ length: 2600 }, () => 1.3 + Math.pow(random(), 5.2) * 25).sort((a, b) => a - b);
  for (const width of stones) {
    const r = width * s;
    const cx = random() * size;
    const cy = random() * size;
    const long = 0.62 + random() * 0.38;
    const turn = random() * Math.PI;
    const cos = Math.cos(turn);
    const sin = Math.sin(turn);
    const rise = r * (0.55 + random() * 0.5);
    const sink = rise * (0.25 + random() * 0.4);
    const shade = (random() - 0.62) * 0.34;
    const corners = 3 + Math.floor(random() * 4);
    const twist = random() * 6.28;
    const reach = Math.ceil(r * 1.3);
    const base = ground[Math.floor(cy) * size + Math.floor(cx)];
    for (let dy = -reach; dy <= reach; dy += 1) {
      for (let dx = -reach; dx <= reach; dx += 1) {
        const u = (dx * cos + dy * sin) / r;
        const v = (-dx * sin + dy * cos) / (r * long);
        const angle = Math.atan2(v, u);
        const d = Math.hypot(u, v) * (1 + 0.13 * Math.cos(angle * corners + twist));
        if (d >= 1.25) continue;
        const k = wrap(Math.floor(cy) + dy, size) * size + wrap(Math.floor(cx) + dx, size);
        if (d < 1) {
          // Worn stones: flat-topped, steep-sided.
          const h = base + rise * Math.pow(1 - Math.pow(d, 3.1), 0.62) - sink;
          if (h > height[k]) { height[k] = h; tone[k] = shade + 0.05 * Math.cos(angle * 2 + twist); }
        } else if (height[k] < base + r) tone[k] -= 0.07 * (1.25 - d) * 4 * Math.min(1, r / 6); // dirt in the lee
      }
    }
  }
  const data = new Uint8Array(size * size * 4);
  const pick = (x: number, y: number) => height[wrap(y, size) * size + wrap(x, size)];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const i = y * size + x;
      const h = height[i];
      const gx = (pick(x + 1, y) - pick(x - 1, y)) * 0.5;
      const gy = (pick(x, y + 1) - pick(x, y - 1)) * 0.5;
      const step = Math.max(2, Math.round(5 * s));
      const around = (pick(x + step, y) + pick(x - step, y) + pick(x, y + step) + pick(x, y - step)) * 0.25;
      const open = Math.max(0, Math.min(1, 0.86 - (around - h) * (0.075 / s)));
      data[i * 4] = Math.max(0, Math.min(255, 128 + tone[i] * 255));
      data[i * 4 + 1] = Math.max(0, Math.min(255, 128 + gx * 72));
      data[i * 4 + 2] = Math.max(0, Math.min(255, 128 + gy * 72));
      data[i * 4 + 3] = open * 255;
    }
  }
  const texture = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.magFilter = THREE.LinearFilter;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.generateMipmaps = true;
  texture.anisotropy = 8;
  texture.colorSpace = THREE.NoColorSpace;
  texture.needsUpdate = true;
  return texture;
}
