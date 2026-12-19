import * as THREE from 'three';

// Building blocks for the launch pad: a small mesh builder for steelwork, and paint that looks
// used. Thousands of bars, rails and pipes end up in a handful of meshes, so they draw quickly.

type Point = readonly [number, number, number];

export class Steelwork {
  private positions: number[] = [];
  private normals: number[] = [];
  private index: number[] = [];

  private quad(a: Point, b: Point, c: Point, d: Point, n: Point) {
    const base = this.positions.length / 3;
    for (const p of [a, b, c, d]) { this.positions.push(p[0], p[1], p[2]); this.normals.push(n[0], n[1], n[2]); }
    this.index.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }

  // A flat face through three or more points given anticlockwise as seen from outside.
  face(...points: Point[]) {
    const [a, b, c] = points;
    const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const n: [number, number, number] = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    const l = Math.hypot(...n) || 1;
    const base = this.positions.length / 3;
    for (const p of points) { this.positions.push(p[0], p[1], p[2]); this.normals.push(n[0] / l, n[1] / l, n[2] / l); }
    for (let i = 2; i < points.length; i += 1) this.index.push(base, base + i - 1, base + i);
    return this;
  }

  // An upright box by its limits.
  block(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number) {
    this.quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1]);
    this.quad([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1]);
    this.quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0]);
    this.quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0]);
    this.quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0]);
    this.quad([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0]);
    return this;
  }

  // The same, by its size and centre.
  box(w: number, h: number, d: number, x: number, y: number, z: number) {
    return this.block(x - w / 2, x + w / 2, y - h / 2, y + h / 2, z - d / 2, z + d / 2);
  }

  // A bar from a to b with a rectangular section.
  beam(a: Point, b: Point, width: number, height = width) {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]) || 1;
    const f = [(b[0] - a[0]) / l, (b[1] - a[1]) / l, (b[2] - a[2]) / l];
    const upright = Math.abs(f[1]) > 0.98;
    let s = upright ? [1, 0, 0] : [-f[2], 0, f[0]];
    const sl = Math.hypot(s[0], s[1], s[2]);
    s = s.map((v) => v / sl);
    const u = [s[1] * f[2] - s[2] * f[1], s[2] * f[0] - s[0] * f[2], s[0] * f[1] - s[1] * f[0]];
    const at = (end: Point, i: number, j: number): Point => [0, 1, 2].map((k) => end[k] + (s[k] * i * width + u[k] * j * height) / 2) as unknown as Point;
    const sides: [number, number, number, number, number[]][] = [[1, -1, 1, 1, s], [-1, 1, -1, -1, s.map((v) => -v)], [1, 1, -1, 1, u], [-1, -1, 1, -1, u.map((v) => -v)]];
    for (const [i0, j0, i1, j1, n] of sides) this.quad(at(a, i0, j0), at(a, i1, j1), at(b, i1, j1), at(b, i0, j0), n as unknown as Point);
    this.quad(at(b, -1, -1), at(b, 1, -1), at(b, 1, 1), at(b, -1, 1), f as unknown as Point);
    this.quad(at(a, 1, -1), at(a, -1, -1), at(a, -1, 1), at(a, 1, 1), f.map((v) => -v) as unknown as Point);
    return this;
  }

  // A round pipe through a list of points. `ends` closes it.
  pipe(points: Point[], radius: number, sides = 8, ends = false) {
    const v = points.map((p) => new THREE.Vector3(...p));
    const base = this.positions.length / 3;
    const tangent = new THREE.Vector3();
    const side = new THREE.Vector3();
    const up = new THREE.Vector3();
    const first = v[1].clone().sub(v[0]).normalize();
    side.set(0, 1, 0);
    if (Math.abs(first.y) > 0.9) side.set(1, 0, 0);
    side.cross(first).normalize();
    v.forEach((p, i) => {
      tangent.copy(v[Math.min(i + 1, v.length - 1)]).sub(v[Math.max(i - 1, 0)]).normalize();
      side.addScaledVector(tangent, -side.dot(tangent)).normalize();
      up.crossVectors(tangent, side);
      for (let k = 0; k < sides; k += 1) {
        const a = (k / sides) * Math.PI * 2;
        const n = [0, 1, 2].map((c) => side.getComponent(c) * Math.cos(a) + up.getComponent(c) * Math.sin(a));
        this.positions.push(p.x + n[0] * radius, p.y + n[1] * radius, p.z + n[2] * radius);
        this.normals.push(n[0], n[1], n[2]);
        if (i === 0) continue;
        const k1 = (k + 1) % sides;
        const r0 = base + (i - 1) * sides;
        const r1 = base + i * sides;
        this.index.push(r0 + k, r0 + k1, r1 + k1, r0 + k, r1 + k1, r1 + k);
      }
    });
    if (ends) {
      for (const [ring, flip] of [[0, true], [v.length - 1, false]] as const) {
        const centre = this.positions.length / 3;
        const n = v[Math.min(ring + 1, v.length - 1)].clone().sub(v[Math.max(ring - 1, 0)]).normalize().multiplyScalar(flip ? -1 : 1);
        this.positions.push(v[ring].x, v[ring].y, v[ring].z);
        this.normals.push(n.x, n.y, n.z);
        for (let k = 0; k < sides; k += 1) {
          const j = (base + ring * sides + k) * 3;
          this.positions.push(this.positions[j], this.positions[j + 1], this.positions[j + 2]);
          this.normals.push(n.x, n.y, n.z);
        }
        for (let k = 0; k < sides; k += 1) { const a = centre + 1 + k; const b = centre + 1 + ((k + 1) % sides); if (flip) this.index.push(centre, b, a); else this.index.push(centre, a, b); }
      }
    }
    return this;
  }

  // A pipe that sags between two points, like a hose or a cable.
  hose(a: Point, b: Point, sag: number, radius: number, steps = 10, sides = 6) {
    const points: Point[] = [];
    for (let i = 0; i <= steps; i += 1) { const t = i / steps; points.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t - Math.sin(t * Math.PI) * sag, a[2] + (b[2] - a[2]) * t]); }
    return this.pipe(points, radius, sides);
  }

  // Handrail along a line of points at floor level: posts, a top rail and a knee rail.
  rail(points: Point[], height = 1.1, gap = 2, thick = 0.055) {
    for (let i = 1; i < points.length; i += 1) {
      const a = points[i - 1];
      const b = points[i];
      const length = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]);
      const count = Math.max(1, Math.round(length / gap));
      for (const y of [height, height * 0.52]) this.beam([a[0], a[1] + y, a[2]], [b[0], b[1] + y, b[2]], thick);
      for (let k = i === 1 ? 0 : 1; k <= count; k += 1) {
        const t = k / count;
        const p: Point = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
        this.beam(p, [p[0], p[1] + height, p[2]], thick);
      }
    }
    return this;
  }

  // Any other shape, moved into place.
  add(geometry: THREE.BufferGeometry, x = 0, y = 0, z = 0, matrix?: THREE.Matrix4) {
    const g = geometry.index ? geometry : geometry.clone();
    if (matrix) g.applyMatrix4(matrix);
    g.translate(x, y, z);
    const p = g.getAttribute('position');
    const n = g.getAttribute('normal');
    const base = this.positions.length / 3;
    for (let i = 0; i < p.count; i += 1) { this.positions.push(p.getX(i), p.getY(i), p.getZ(i)); this.normals.push(n.getX(i), n.getY(i), n.getZ(i)); }
    if (g.index) for (let i = 0; i < g.index.count; i += 1) this.index.push(base + g.index.getX(i));
    else for (let i = 0; i < p.count; i += 1) this.index.push(base + i);
    g.dispose();
    geometry.dispose();
    return this;
  }

  build() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setIndex(this.index);
    return geometry;
  }
}

// ---------- paint ----------

export interface Paint {
  color: string | [number, number, number];
  roughness: number;
  metalness?: number;
  grime?: number; // uneven dirt, 0..1
  streaks?: number; // rain marks running down upright faces
  rust?: number;
  panels?: [number, number]; // seams every so many metres, across and up
  seam?: number; // half-width of a seam, metres
  extra?: string; // more GLSL: may change `diffuseColor` and `wear`, reads `vPad` (metres) and `vPadN`
}

// The noise picture of the launch scene (see launchTextures.ts); LaunchSite puts it here.
export const padNoise: { value: THREE.Texture | null } = { value: null };

// Standard paint plus wear worked out from the position in metres, so nothing needs a texture map
// of its own and nothing looks stretched.
export function paint({ color, roughness, metalness = 0, grime = 0.35, streaks = 0, rust = 0, panels, seam = 0.05, extra = '' }: Paint) {
  const material = new THREE.MeshStandardMaterial({ roughness, metalness });
  if (typeof color === 'string') material.color.set(color); else material.color.setRGB(...color);
  material.defines = { ...material.defines, PAD_GRIME: grime.toFixed(3), PAD_STREAKS: streaks.toFixed(3), PAD_RUST: rust.toFixed(3), ...(panels ? { PAD_PANELS: `vec2(${panels[0].toFixed(3)}, ${panels[1].toFixed(3)})`, PAD_SEAM: seam.toFixed(4) } : {}) };
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uPadNoise = padNoise;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPad;\nvarying vec3 vPadN;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vPadN = normal;
        #ifdef USE_INSTANCING
          vPad = (instanceMatrix * vec4(position, 1.0)).xyz;
        #else
          vPad = position;
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vPad;\nvarying vec3 vPadN;\nuniform sampler2D uPadNoise;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        float wear = 0.0;
        {
          vec3 w = vPadN * vPadN;
          w *= w;
          w /= max(w.x + w.y + w.z, 1e-4);
          vec4 broad = texture2D(uPadNoise, vPad.zy * 0.043) * w.x + texture2D(uPadNoise, vPad.xz * 0.043) * w.y + texture2D(uPadNoise, vPad.xy * 0.043) * w.z;
          vec4 fine = texture2D(uPadNoise, vPad.zy * 0.37) * w.x + texture2D(uPadNoise, vPad.xz * 0.37) * w.y + texture2D(uPadNoise, vPad.xy * 0.37) * w.z;
          float run = smoothstep(0.52, 0.86, texture2D(uPadNoise, vec2((vPad.x + vPad.z) * 0.33, vPad.y * 0.021)).g) * (1.0 - w.y) * PAD_STREAKS;
          wear = ((broad.r - 0.5) * 0.9 + (fine.a - 0.5) * 0.55) * PAD_GRIME;
          diffuseColor.rgb *= (1.0 + wear) * (1.0 - run * 0.42);
          float rusty = smoothstep(0.60, 0.84, broad.g * 0.62 + fine.b * 0.38 + run * 0.22) * PAD_RUST;
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.16, 0.068, 0.03) * (0.7 + 0.6 * fine.r), rusty);
          wear += rusty * 0.5 + run * 0.2;
          #ifdef PAD_PANELS
            vec2 pu = w.y > 0.5 ? vPad.xz : vec2(w.x > w.z ? vPad.z : vPad.x, vPad.y);
            vec2 away = abs(fract(pu / PAD_PANELS) - 0.5) * PAD_PANELS;
            vec2 wide = fwidth(pu);
            vec2 seam = smoothstep(PAD_PANELS * 0.5 - PAD_SEAM - wide, PAD_PANELS * 0.5 - PAD_SEAM * 0.3, away) * clamp(PAD_SEAM * 1.5 / (wide + PAD_SEAM * 0.6), 0.0, 1.0);
            vec2 id = floor(pu / PAD_PANELS);
            diffuseColor.rgb *= (1.0 - 0.45 * max(seam.x, seam.y)) * (0.95 + 0.1 * fract(sin(dot(id, vec2(12.9898, 78.233))) * 43758.5453));
          #endif
          ${extra}
        }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = clamp(roughnessFactor + wear * 0.35, 0.06, 1.0);');
  };
  // Two materials with different extra code must not share one program.
  material.customProgramCacheKey = () => `pad:${extra}`;
  return material;
}

export const steelGrey = paint({ color: [0.30, 0.33, 0.35], roughness: 0.52, metalness: 0.35, grime: 0.4, streaks: 0.6, rust: 0.35 });
export const steelDark = paint({ color: [0.085, 0.095, 0.105], roughness: 0.62, metalness: 0.4, grime: 0.5, streaks: 0.3, rust: 0.3 });
export const steelLight = paint({ color: [0.56, 0.58, 0.58], roughness: 0.45, metalness: 0.2, grime: 0.3, streaks: 0.5, rust: 0.16 });
export const galvanised = paint({ color: [0.46, 0.48, 0.49], roughness: 0.42, metalness: 0.7, grime: 0.35 });
export const paintWhite = paint({ color: [0.78, 0.77, 0.73], roughness: 0.5, grime: 0.22, streaks: 0.45, rust: 0.05 });
export const paintRed = paint({ color: [0.42, 0.06, 0.03], roughness: 0.55, grime: 0.3, streaks: 0.4 });
export const paintYellow = paint({ color: [0.68, 0.40, 0.03], roughness: 0.55, grime: 0.35, streaks: 0.3 });
export const plated = paint({ color: [0.27, 0.295, 0.31], roughness: 0.55, metalness: 0.3, grime: 0.5, streaks: 0.8, rust: 0.4, panels: [3.6, 2.53] });
export const cladding = paint({ color: [0.60, 0.60, 0.57], roughness: 0.7, grime: 0.3, streaks: 0.6, panels: [1.2, 4] });
export const whitePanel = paint({ color: [0.80, 0.80, 0.77], roughness: 0.38, grime: 0.12, streaks: 0.15, panels: [1.4, 1.6], seam: 0.009 });
export const scorched = paint({ color: [0.05, 0.046, 0.042], roughness: 0.92, metalness: 0.05, grime: 0.9, rust: 0.35 });
export const rubber = paint({ color: [0.022, 0.023, 0.026], roughness: 0.75, grime: 0.4 });
export const lamp = new THREE.MeshStandardMaterial({ color: '#fff8ea', emissive: '#fff1d6', emissiveIntensity: 3 });
export const glazing = new THREE.MeshStandardMaterial({ color: '#0f1a22', roughness: 0.08, metalness: 0.6 });
export const clearGlass = new THREE.MeshStandardMaterial({ color: '#cfe3ea', roughness: 0.04, metalness: 0.1, transparent: true, opacity: 0.13, side: THREE.DoubleSide, depthWrite: false });
