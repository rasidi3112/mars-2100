import { useEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { HAB_PADS, LANDING_SPOTS, RESOURCE_TARGET, RIDGE } from '../mission/settlement';
import { MARS_SITES } from './marsSites';
import { valueNoise, type Terrain } from './terrain';
import { marsColour } from './marsGround';
import { padNoise } from './padKit';

// Rocks. Those wider than about a metre stand where HiRISE saw them, found by their shadows. The
// smaller ones, which no orbiter can see, are scattered by the rule that fits every landing site so
// far: the ground covered by rocks wider than D falls off as k·exp(−q·D), with q = 1.79 + 0.152/k
// (Golombek & Rapp 1997). k is about 3 % where InSight landed.
//
// GAMEPLAY: the boulders beside the resource target and on the ridge are added.

function createRock(seed: number, detail: number) {
  let s = seed * 7919 + 13;
  const random = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  const raw = new THREE.IcosahedronGeometry(1, detail);
  raw.deleteAttribute('uv');
  raw.deleteAttribute('normal');
  const geometry = mergeVertices(raw, 1e-4);
  raw.dispose();
  const cuts = Array.from({ length: 9 + Math.floor(random() * 7) }, () => {
    const y = random() * 1.7 - 0.7;
    const a = random() * Math.PI * 2;
    const r = Math.sqrt(Math.max(0, 1 - Math.min(1, y * y)));
    return { n: new THREE.Vector3(Math.cos(a) * r, y, Math.sin(a) * r).normalize(), d: 0.56 + random() * 0.36 };
  });
  const p = geometry.getAttribute('position') as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const sx = 0.86 + random() * 0.34;
  const sz = 0.72 + random() * 0.3;
  const sy = 0.55 + random() * 0.3;
  for (let i = 0; i < p.count; i += 1) {
    v.fromBufferAttribute(p, i);
    const swell = 1 + 0.17 * valueNoise(v.x * 10 + seed * 3, v.z * 10 + v.y * 7, 9, seed) + 0.07 * valueNoise(v.x * 31 + v.y * 17, v.z * 31, 9, seed + 1);
    v.multiplyScalar(swell);
    // Broken along flat faces, the edges then worn round by blown sand.
    for (const cut of cuts) { const over = v.dot(cut.n) - cut.d; if (over > 0) v.addScaledVector(cut.n, -over * 0.94); }
    v.multiplyScalar(1 + 0.022 * valueNoise(v.x * 90, v.z * 90 + v.y * 60, 9, seed + 5));
    p.setXYZ(i, v.x * sx, v.y * sy, v.z * sz);
  }
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

interface Rock { x: number; y: number; z: number; w: number; tall: number; ry: number; rx: number; rz: number; tone: number }

function scatter(terrain: Terrain, boulders: Float32Array, small: boolean) {
  const own = MARS_SITES[terrain.site.id];
  let s = terrain.site.id.length * 92821 + 77;
  const random = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  const large: Rock[] = [];
  const fine: Rock[] = [];
  const clear: [number, number, number][] = [[...LANDING_SPOTS.divert, 5.6], [...HAB_PADS.plain, 11], [...HAB_PADS.outcrop, 10.5], [23, 1.5, 9.5], [...RESOURCE_TARGET, 3.5], [-34, -28, 4], [-8, -6, 4]];
  const put = (list: Rock[], x: number, z: number, w: number, force = false) => {
    if (!force) {
      for (const [cx, cz, r] of clear) if (Math.hypot(x - cx, z - cz) < r + w * 0.5) return;
      if (w > 0.34 && Math.hypot(x - 3, z + 3) < 23 && x > RIDGE.x + 5) return;
    }
    const tall = 0.72 + random() * 0.5;
    list.push({ x, z, w, tall, y: terrain.height(x, z) - w * (0.10 + random() * 0.12), ry: random() * 6.283, rx: (random() - 0.5) * 0.5, rz: (random() - 0.5) * 0.5, tone: random() });
  };
  for (let i = 0; i < boulders.length; i += 3) put(large, boulders[i], boulders[i + 1], Math.min(boulders[i + 2], 2.2) * own.boulders);
  // Numbers per square metre between two widths, from the rule above.
  const k = own.rocks;
  const q = 1.79 + 0.152 / k;
  const per = (d: number) => (k * q * Math.exp(-q * d)) / ((Math.PI * d * d) / 4);
  const band = (from: number, to: number, reach: number, list: Rock[], share: number) => {
    const steps = 10;
    for (let i = 0; i < steps; i += 1) {
      const d = from * Math.pow(to / from, (i + 0.5) / steps);
      const width = from * (Math.pow(to / from, (i + 1) / steps) - Math.pow(to / from, i / steps));
      const n = per(d) * width * Math.PI * reach * reach * share;
      for (let j = 0; j < n; j += 1) {
        const a = random() * Math.PI * 2;
        const r = Math.sqrt(random()) * reach;
        const x = Math.cos(a) * r;
        const z = Math.sin(a) * r;
        // Rocks lie in patches.
        if (random() > 0.55 + 0.6 * valueNoise(x, z, 9, 71) + 0.35 * valueNoise(x, z, 3.1, 73)) continue;
        put(list, x, z, d * (0.85 + random() * 0.3));
      }
    }
  };
  band(0.26, 0.9, small ? 90 : 150, large, 1.3);
  band(0.1, 0.26, small ? 34 : 60, fine, small ? 0.7 : 1.35);
  band(0.045, 0.1, small ? 13 : 26, fine, small ? 0.5 : 1.0);
  for (let i = 0; i < 74; i += 1) {
    const z = RIDGE.z0 - 2 + random() * (RIDGE.z1 - RIDGE.z0 + 4);
    put(large, RIDGE.x + (random() - 0.5) * 6.5, z, 0.35 + Math.pow(random(), 1.7) * 2.3, true);
  }
  const [hx, hz] = LANDING_SPOTS.direct;
  for (let i = 0; i < 10 + terrain.site.hazard * 9; i += 1) {
    const a = random() * Math.PI * 2;
    const r = 5.4 + random() * 8;
    const x = hx + Math.cos(a) * r;
    const z = hz + Math.sin(a) * r;
    // Not on the resource marker, and not where the rover waits.
    if (Math.hypot(x - RESOURCE_TARGET[0], z - RESOURCE_TARGET[1]) < 3 || Math.hypot(x - hx + 5, z - hz - 2.5) < 3.2) continue;
    put(large, x, z, 0.4 + Math.pow(random(), 2) * 1.5, true);
  }
  return { large, fine };
}

function rockMaterial(dust: THREE.Color) {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 });
  const uniforms = { uPadNoise: padNoise, uDustTone: { value: dust } };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRock;\nvarying vec3 vRockN;\nvarying vec3 vWorldN;\nvarying float vWide;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        vRock = position; vRockN = normal;
        #ifdef USE_INSTANCING
          vWorldN = normalize(mat3(instanceMatrix) * normal); vWide = length(instanceMatrix[0].xyz);
        #else
          vWorldN = normal; vWide = 1.0;
        #endif`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRock;\nvarying vec3 vRockN;\nvarying vec3 vWorldN;\nvarying float vWide;\nuniform sampler2D uPadNoise;\nuniform vec3 uDustTone;\nvec3 rockLean;')
      .replace('#include <color_fragment>', `#include <color_fragment>
        {
          vec3 w = vRockN * vRockN; w *= w; w /= max(w.x + w.y + w.z, 1e-4);
          vec3 p = vRock * (0.10 + 0.22 * vWide);
          vec4 n1 = texture2D(uPadNoise, p.zy) * w.x + texture2D(uPadNoise, p.xz) * w.y + texture2D(uPadNoise, p.xy) * w.z;
          vec4 n2 = texture2D(uPadNoise, p.zy * 4.3) * w.x + texture2D(uPadNoise, p.xz * 4.3) * w.y + texture2D(uPadNoise, p.xy * 4.3) * w.z;
          vec3 grain = vec3(n1.b - 0.5, n2.b - 0.5, n2.a - 0.5);
          diffuseColor.rgb *= 1.0 + grain.x * 0.55 + grain.y * 0.45 + grain.z * 0.35;
          // Pits left by gas bubbles or by the wind.
          float pit = smoothstep(0.62, 0.80, n2.b) * 0.5;
          diffuseColor.rgb *= 1.0 - pit * 0.45;
          // Dust lies on what faces up, and creeps up from the ground.
          float top = smoothstep(0.30, 0.95, vWorldN.y + (n1.r - 0.5) * 0.9);
          float foot = smoothstep(-0.05, -0.45, vRock.y);
          diffuseColor.rgb = mix(diffuseColor.rgb, uDustTone, clamp(top * 0.62 + foot * 0.7, 0.0, 0.88));
          rockLean = vec3(n2.r - n1.a, n2.g - n1.r, n2.a - n1.g) * 0.55 + vec3(dFdx(n2.b), dFdy(n2.b), 0.0) * 2.2;
        }`)
      .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\nnormal = normalize(normal + rockLean * 0.42);');
  };
  material.customProgramCacheKey = () => 'mars-rock';
  return material;
}

export function MarsRocks({ terrain, boulders, small }: { terrain: Terrain; boulders: Float32Array; small: boolean }) {
  const site = MARS_SITES[terrain.site.id];
  const groups = useMemo(() => {
    const { large, fine } = scatter(terrain, boulders, small);
    const near = (r: Rock) => Math.hypot(r.x, r.z) < 62;
    const split = (list: Rock[], shapes: THREE.BufferGeometry[]) => shapes.map((geometry, i) => ({ geometry, rocks: list.filter((_, n) => n % shapes.length === i) }));
    // The bigger a rock looks, the finer its shape. Shadows of pebbles are too small to be drawn.
    return [
      ...split(large.filter((r) => near(r) && r.w >= 0.6), [3, 7, 11, 19, 23, 31].map((n) => createRock(n, small ? 5 : 10))).map((g) => ({ ...g, shade: true })),
      ...split(large.filter((r) => near(r) && r.w < 0.6), [43, 47, 53, 59].map((n) => createRock(n, small ? 2 : 4))).map((g) => ({ ...g, shade: true })),
      ...split(large.filter((r) => !near(r) && r.w >= 0.8), [5, 13].map((n) => createRock(n, small ? 1 : 3))).map((g) => ({ ...g, shade: false })),
      ...split(large.filter((r) => !near(r) && r.w < 0.8), [29, 67].map((n) => createRock(n, 1))).map((g) => ({ ...g, shade: false })),
      ...split(fine.filter((r) => r.w >= 0.12), [2, 17, 37].map((n) => createRock(n, small ? 1 : 2))).map((g) => ({ ...g, shade: true })),
      ...split(fine.filter((r) => r.w < 0.12), [41, 61].map((n) => createRock(n, 1))).map((g) => ({ ...g, shade: false })),
    ].filter((g) => g.rocks.length > 0);
  }, [terrain, boulders, small]);
  const material = useMemo(() => rockMaterial(marsColour((site.photo[0][0] + site.photo[0][1]) / 2 * 1.06)), [site]);
  const refs = useRef<(THREE.InstancedMesh | null)[]>([]);
  useEffect(() => () => { groups.forEach((g) => g.geometry.dispose()); }, [groups]);
  useEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const c = new THREE.Color();
    const at = new THREE.Vector3();
    const size = new THREE.Vector3();
    groups.forEach(({ rocks }, i) => {
      const mesh = refs.current[i];
      if (!mesh) return;
      rocks.forEach((rock, n) => {
        e.set(rock.rx, rock.ry, rock.rz);
        const half = rock.w / 2;
        m.compose(at.set(rock.x, rock.y + half * 0.3, rock.z), q.setFromEuler(e), size.set(half * 1.12, half * 1.18 * rock.tall, half * 1.12));
        mesh.setMatrixAt(n, m);
        // Dark basalt for the most part, some of it paler.
        mesh.setColorAt(n, marsColour(0.075 + 0.075 * Math.pow(rock.tone, 1.6), c));
      });
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
      mesh.computeBoundingSphere();
    });
  }, [groups]);
  return (
    <group>
      {groups.map(({ geometry, rocks, shade }, i) => (
        <instancedMesh key={`${terrain.site.id}-${i}-${rocks.length}`} ref={(node) => { refs.current[i] = node; }} args={[geometry, material, rocks.length]} castShadow={shade} receiveShadow />
      ))}
    </group>
  );
}
