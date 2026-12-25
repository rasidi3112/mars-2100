import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { Steelwork, paint } from './padKit';

// The capsule that carries the lander through the air of Mars, and the module that carried it there.
//
// The shape is the one every NASA lander since Viking has used: a blunt cone of 70 degrees with a
// round nose (radius a quarter of the width) in front, and a smaller cone behind. In front lie tiles
// of a light, charring material with sealed gaps, as on Curiosity's and Perseverance's shields.
// It is 6.6 m wide; Perseverance's was 4.5 m. The vehicle itself is conceptual.
//
// Frame: +z is the direction of flight, the origin lies in the plane of the widest edge.

export type Signal = { current: number };

export const SHELL_RADIUS = 3.3;

const turned = (points: [number, number][], segments = 96, inward = false) => {
  // Lathe around y, then lay the axis along z. Points must climb, or the skin faces inward.
  const climb = (points[0][1] <= points[points.length - 1][1]) !== inward ? points : [...points].reverse();
  const geometry = new THREE.LatheGeometry(climb.map(([r, z]) => new THREE.Vector2(Math.max(r, 1e-4), z)), segments);
  geometry.rotateX(Math.PI / 2);
  return geometry;
};

const shieldProfile = (() => {
  const nose = SHELL_RADIUS * 0.5;
  const points: [number, number][] = [];
  const slope = Math.tan((20 * Math.PI) / 180);
  for (let i = 0; i <= 12; i += 1) { const a = ((i / 12) * 20 * Math.PI) / 180; points.push([nose * Math.sin(a), -nose * (1 - Math.cos(a))]); }
  const [r0, z0] = points[points.length - 1];
  const r1 = SHELL_RADIUS - 0.13;
  for (let i = 1; i <= 10; i += 1) { const r = r0 + ((r1 - r0) * i) / 10; points.push([r, z0 - (r - r0) * slope]); }
  const z1 = points[points.length - 1][1];
  for (let i = 1; i <= 8; i += 1) { const a = ((20 + (i / 8) * 95) * Math.PI) / 180; points.push([r1 + 0.13 * (Math.sin(a) - Math.sin((20 * Math.PI) / 180)) * 1.52, z1 - 0.165 * (Math.cos((20 * Math.PI) / 180) - Math.cos(a))]); }
  const edge = points[points.length - 1][1];
  return points.map(([r, z]): [number, number] => [r, z - edge]);
})();
export const SHIELD_DEPTH = shieldProfile[0][1];

// ---------- glow ----------

// What a surface at this temperature sends out, in the scene's light units. A black body at the
// melting point of platinum (2042 K) shines with 600,000 cd/m² (the old definition of the candela);
// a white wall in the sunlight of Mars with some 17,500, which here is 1.88.
const GLOW_GLSL = /* glsl */ `
  vec3 glowOf(float kelvin) {
    float t = max(kelvin, 600.0);
    float y = 64.5 * exp(-25240.0 * (1.0 / t - 1.0 / 2042.0));
    vec3 um = vec3(0.61, 0.55, 0.465);
    vec3 p = exp(-14388.0 / um / t) / pow(um, vec3(5.0));
    return p * y / dot(p, vec3(0.2126, 0.7152, 0.0722));
  }
`;
const glowLevel = (kelvin: number) => 64.5 * Math.exp(-25240 * (1 / Math.max(kelvin, 600) - 1 / 2042));

interface ShieldUniforms { uKelvin: { value: number }; uStop: { value: number }; uChar: { value: number } }

function createShieldMaterial(): { material: THREE.MeshStandardMaterial; uniforms: ShieldUniforms } {
  const uniforms: ShieldUniforms = { uKelvin: { value: 210 }, uStop: { value: 1 }, uChar: { value: 0 } };
  const material = paint({
    color: [0.33, 0.205, 0.125], roughness: 0.86, grime: 0.4,
    // Rings of tiles, each ring cut into more pieces than the one inside it.
    extra: `
      float rr = length(vPad.xy);
      float aa = atan(vPad.y, vPad.x) / 6.2831853 + 0.5;
      float ring = rr < 0.42 ? 0.0 : floor((rr - 0.42) / 0.58) + 1.0;
      float pieces = ring < 0.5 ? 1.0 : 6.0 + 6.0 * ring;
      float along = fract(aa * pieces + 0.5 * mod(ring, 2.0));
      float gapA = (0.5 - abs(along - 0.5)) * 6.2831853 * rr / pieces;
      float gapR = ring < 0.5 ? 0.42 - rr : (0.5 - abs(fract((rr - 0.42) / 0.58) - 0.5)) * 0.58;
      if (ring < 0.5) gapA = 1.0;
      float gap = min(gapA, gapR);
      float soft = fwidth(gap) + 0.004;
      float seamed = 1.0 - smoothstep(0.012, 0.012 + soft, gap);
      float tile = fract(sin(ring * 17.3 + floor(aa * pieces + 0.5 * mod(ring, 2.0)) * 41.7) * 4375.85);
      if (vPadN.z < 0.12) seamed = 0.0;
      diffuseColor.rgb *= 0.90 + 0.20 * tile;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.12, 0.075), seamed * 0.8);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.035, 0.030, 0.027) * (0.7 + 0.7 * fine.r), uChar * (0.86 - 0.3 * seamed));
      // Where the heat goes: most at the nose, on the side turned into the stream, and at the edge;
      // on the lee side the flow breaks up into streaks that heat it more. Seams stand a little proud.
      vec2 nose = vPad.xy - vec2(0.0, 0.55);
      float lee = smoothstep(0.35, -0.75, vPad.y / 3.3);
      float fan = texture2D(uPadNoise, vec2(aa * 3.1, rr * 0.018)).r * 0.6 + texture2D(uPadNoise, vec2(aa * 9.7 + 0.3, rr * 0.04)).g * 0.4;
      vHeat = 0.56 + 0.30 * exp(-dot(nose, nose) * 0.75) + 0.24 * smoothstep(2.35, 3.2, rr) * (0.7 + 0.5 * lee)
        + 0.62 * (fan - 0.42) * lee * smoothstep(0.5, 1.8, rr) + (tile - 0.5) * 0.07 + seamed * 0.09 + wear * 0.22;`,
  });
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform float uKelvin;\nuniform float uStop;\nuniform float uChar;\nfloat vHeat = 0.6;\n${GLOW_GLSL}`)
      .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance += glowOf(uKelvin * pow(clamp(vHeat, 0.25, 1.05), 0.25)) * uStop * smoothstep(-0.5, 0.25, vPadN.z);');
  };
  material.customProgramCacheKey = () => 'heat-shield';
  material.shadowSide = THREE.DoubleSide; // it is open behind: both skins must cast the shadow
  return { material, uniforms };
}

// `heat` in °C, `char` 0..1: how far the surface has burnt.
export function HeatShield({ heat, char }: { heat: Signal; char: Signal }) {
  const geometry = useMemo(() => {
    const front = turned(shieldProfile, 128);
    return front;
  }, []);
  // The hollow side: bare composite, a stiffening ring, the joints to the shell, and a box that
  // reads the sensors buried in the tiles, as on Perseverance's shield.
  const inside = useMemo(() => turned([...shieldProfile.slice(0, 23).map(([r, z]): [number, number] => [r * 0.985, z - 0.075]), [3.21, 0.02], [shieldProfile[shieldProfile.length - 1][0], 0]], 128, true), []);
  const fittings = useMemo(() => {
    const kit = new Steelwork();
    const deep = (r: number) => { let i = 1; while (i < 22 && shieldProfile[i][0] < r) i += 1; const [r0, z0] = shieldProfile[i - 1]; const [r1, z1] = shieldProfile[i]; return z0 + ((z1 - z0) * (r - r0)) / (r1 - r0) - 0.1; };
    kit.add(new THREE.TorusGeometry(2.12, 0.05, 8, 72), 0, 0, deep(2.12));
    kit.add(new THREE.TorusGeometry(0.98, 0.035, 8, 48), 0, 0, deep(0.98));
    for (let i = 0; i < 9; i += 1) { const a = (i / 9) * Math.PI * 2 + 0.2; kit.box(0.2, 0.2, 0.12, Math.cos(a) * 2.94, Math.sin(a) * 2.94, deep(2.94) - 0.03); }
    kit.box(0.62, 0.42, 0.2, 0.55, -0.5, deep(1.12) - 0.12);
    for (const [r, a] of [[0.4, 1.9], [1.3, 0.4], [1.62, 2.5], [1.9, 4.05], [2.55, 5.3], [2.62, 1.2], [2.6, 3.2]]) {
      const x = Math.cos(a) * r;
      const y = Math.sin(a) * r;
      kit.pipe([0, 0.34, 0.68, 1].map((f): [number, number, number] => { const px = 0.55 + (x - 0.55) * f; const py = -0.5 + (y + 0.5) * f; return [px, py, deep(Math.hypot(px, py)) + 0.01]; }), 0.018, 5);
      kit.box(0.1, 0.1, 0.05, x, y, deep(r));
    }
    return kit.build();
  }, []);
  const { material, uniforms } = useMemo(createShieldMaterial, []);
  const back = useMemo(() => paint({ color: [0.40, 0.335, 0.225], roughness: 0.72, grime: 0.5, extra: `
      float rr = length(vPad.xy);
      float aa = atan(vPad.y, vPad.x) / 6.2831853 + 0.5;
      float gore = (0.5 - abs(fract(aa * 14.0) - 0.5)) * 6.2831853 * rr / 14.0;
      float line = min(gore, min(abs(rr - 1.55), abs(rr - 2.68)));
      diffuseColor.rgb *= 0.92 + 0.14 * fract(sin(floor(aa * 14.0) * 12.9 + step(1.55, rr) * 31.7) * 4375.85);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.62, 0.58, 0.50), 0.75 * (1.0 - smoothstep(0.022, 0.028 + fwidth(line), line)));` }), []);
  const metal = useMemo(() => paint({ color: [0.20, 0.20, 0.20], roughness: 0.45, metalness: 0.5, grime: 0.3 }), []);
  useFrame(() => {
    // At its hottest the shield outshines the sunlit shell twenty times over. No camera holds both,
    // so its light is held back the more the brighter it gets, as in a picture made of two exposures.
    uniforms.uKelvin.value = heat.current + 273;
    uniforms.uStop.value = 1 / (1 + 1.25 * glowLevel(heat.current + 273));
    uniforms.uChar.value = char.current;
  });
  return (
    <group>
      <mesh geometry={geometry} material={material} castShadow receiveShadow />
      <mesh geometry={inside} material={back} receiveShadow />
      <mesh geometry={fittings} material={metal} castShadow receiveShadow />
    </group>
  );
}

// ---------- backshell ----------

const SHELL_PROFILE: [number, number][] = [[3.2, 0.03], [3.285, 0], [3.3, -0.07], [3.255, -0.19], [2.36, -1.74], [2.33, -1.79], [1.36, -2.52], [1.33, -2.56], [0.92, -2.71], [0.86, -2.73], [0.84, -3.12], [0.8, -3.16], [0.0, -3.2]];

function createShellMaterial(char: { value: number }) {
  const material = paint({
    color: [0.74, 0.7, 0.62], roughness: 0.62, grime: 0.22,
    extra: `
      float rr = length(vPad.xy);
      float aa = atan(vPad.y, vPad.x) / 6.2831853 + 0.5;
      float ribs = (0.5 - abs(fract(aa * 12.0) - 0.5)) * 6.2831853 * rr / 12.0;
      float hoop = min(min(abs(vPad.z + 0.92), abs(vPad.z + 1.76)), min(abs(vPad.z + 2.54), abs(vPad.z + 2.72)));
      float line = min(ribs, hoop);
      float seamed = 1.0 - smoothstep(0.008, 0.012 + fwidth(line), line);
      float patchy = fract(sin(floor(aa * 12.0) * 12.9 + floor(vPad.z / 0.84) * 78.2) * 4375.85);
      diffuseColor.rgb *= 0.94 + 0.09 * patchy;
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.30, 0.27, 0.23), seamed * 0.75);
      // A dark band where the shell meets the shield, and an orange ring around the parachute can.
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10, 0.095, 0.09), smoothstep(-0.20, -0.17, vPad.z));
      if (vPad.z < -2.76 && vPad.z > -3.05) diffuseColor.rgb = vec3(0.62, 0.20, 0.05) * (1.0 + wear);
      // Soot carried round the edge by the hot gas.
      float soot = uShellChar * smoothstep(-2.3, -0.1, vPad.z + fine.r * 0.9 + (texture2D(uPadNoise, vec2(aa * 7.0, vPad.z * 0.05)).g - 0.5) * 1.6);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.11, 0.085, 0.066), soot * 0.72);`,
  });
  const compile = material.onBeforeCompile;
  material.onBeforeCompile = (shader, renderer) => {
    compile.call(material, shader, renderer);
    shader.uniforms.uShellChar = char;
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uShellChar;');
  };
  material.customProgramCacheKey = () => 'backshell';
  material.shadowSide = THREE.DoubleSide;
  return material;
}

// A point on the first cone of the shell, `lift` metres above its skin, at an angle round the axis.
function onShell(angle: number, z: number, lift = 0): [number, number, number] {
  const r = z > -1.76 ? 3.255 - ((-0.19 - z) / 1.55) * 0.895 : 2.33 - ((-1.79 - z) / 0.73) * 0.97;
  return [Math.cos(angle) * (r + lift), Math.sin(angle) * (r + lift), z + lift * 0.4];
}

function decal(text: string) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 96;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#23272b';
    ctx.font = '700 76px "Space Grotesk", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, 256, 52);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

// A strip of the shell's own surface, for lettering.
function shellPatch(angle: number, width: number, z0: number, z1: number) {
  const cols = 16;
  const geometry = new THREE.PlaneGeometry(1, 1, cols, 1);
  const p = geometry.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i += 1) {
    const [x, y, z] = onShell(angle + p.getX(i) * width, z0 + (p.getY(i) + 0.5) * (z1 - z0), 0.012);
    p.setXYZ(i, x, y, z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

const THRUSTER_ANGLES = [0.42, 1.15, 1.99, 2.72, 3.56, 4.29, 5.13, 5.86];

export function Backshell({ char }: { char?: Signal }) {
  const soot = useMemo(() => ({ value: 0 }), []);
  const shell = useMemo(() => turned(SHELL_PROFILE, 96), []);
  const inner = useMemo(() => turned([[3.16, 0.02], [2.24, -1.72], [1.26, -2.46], [0, -2.6]], 48), []);
  const material = useMemo(() => createShellMaterial(soot), [soot]);
  const lining = useMemo(() => { const m = paint({ color: [0.34, 0.27, 0.16], roughness: 0.6, metalness: 0.2, grime: 0.3 }); m.side = THREE.BackSide; return m; }, []);
  const dark = useMemo(() => paint({ color: [0.05, 0.052, 0.056], roughness: 0.5, metalness: 0.5, grime: 0.3 }), []);
  const glass = useMemo(() => new THREE.MeshStandardMaterial({ color: '#0d1720', roughness: 0.07, metalness: 0.55 }), []);
  const letters = useMemo(() => new THREE.MeshStandardMaterial({ map: decal('MARS 2100'), transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 }), []);
  const lettering = useMemo(() => [shellPatch(Math.PI * 0.5, -0.62, -1.42, -1.08), shellPatch(Math.PI * 1.5, -0.62, -1.42, -1.08)], []);
  const fittings = useMemo(() => {
    const kit = new Steelwork();
    const dir = new THREE.Vector3();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    for (const a of THRUSTER_ANGLES) {
      // Small attitude thrusters, sunk into the shell in pairs.
      for (const side of [-1, 1]) {
        const p = onShell(a + side * 0.055, -0.62, 0.0);
        dir.set(Math.cos(a), Math.sin(a), -0.55).normalize();
        kit.add(new THREE.CylinderGeometry(0.085, 0.05, 0.12, 14, 1, true), ...p, new THREE.Matrix4().makeRotationFromQuaternion(q.setFromUnitVectors(up, dir)));
      }
    }
    // Bolts of the separation joint and the rim of the hatch.
    for (let i = 0; i < 9; i += 1) { const a = (i / 9) * Math.PI * 2 + 0.2; const p = onShell(a, -0.24, 0.02); kit.box(0.16, 0.16, 0.1, ...p); }
    const hatch: [number, number, number][] = [];
    for (let i = 0; i <= 40; i += 1) { const t = (i / 40) * Math.PI * 2; const s = Math.sign(Math.cos(t)) * Math.pow(Math.abs(Math.cos(t)), 0.55); const c = Math.sign(Math.sin(t)) * Math.pow(Math.abs(Math.sin(t)), 0.55); hatch.push(onShell(s * 0.2, -1.0 + c * 0.52, 0.015)); }
    kit.pipe(hatch, 0.028, 6);
    return kit.build();
  }, []);
  useFrame(() => { soot.value = char ? char.current : 0; });
  return (
    <group>
      <mesh geometry={shell} material={material} castShadow receiveShadow />
      <mesh geometry={inner} material={lining} />
      <mesh geometry={fittings} material={dark} />
      {lettering.map((geometry, i) => <mesh key={i} geometry={geometry} material={letters} />)}
      {[-0.36, 0.36].map((a) => {
        const p = onShell(a, -1.05, 0.004);
        return (
          <mesh key={a} position={p} rotation={[0, 0, a]} material={glass}>
            <sphereGeometry args={[0.15, 20, 14]} />
          </mesh>
        );
      })}
    </group>
  );
}

// ---------- cruise module ----------

export function solarTexture() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 256;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#b9b7ae';
    ctx.fillRect(0, 0, 512, 256);
    for (let y = 0; y < 8; y += 1) for (let x = 0; x < 16; x += 1) {
      const t = ((x * 7 + y * 13) % 5) / 5;
      ctx.fillStyle = `rgb(${10 + t * 7}, ${19 + t * 9}, ${44 + t * 18})`;
      ctx.fillRect(x * 32 + 1.5, y * 32 + 1.5, 29, 29);
      ctx.fillStyle = 'rgba(170,176,186,.4)';
      for (let k = 1; k < 4; k += 1) ctx.fillRect(x * 32 + 1.5, y * 32 + k * 8, 29, 0.7);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

const WINGS = [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4];

// Propulsion, power and supplies for the trip. It sits against the heat shield, as on Apollo and
// Orion, so the capsule rides nose-up on the rocket and the crew boards through the side hatch. It
// is cast off ten minutes before the air begins.
export function CruiseModule({ arrays, sun }: { arrays: boolean; sun?: THREE.Vector3 }) {
  const wings = useRef<(THREE.Group | null)[]>([]);
  const turn = useMemo(() => ({ q: new THREE.Quaternion(), s: new THREE.Vector3() }), []);
  useFrame(() => {
    // Each wing turns on its boom until its cells face the Sun.
    if (sun) for (const wing of wings.current) if (wing?.parent) {
      turn.s.copy(sun).applyQuaternion(wing.parent.getWorldQuaternion(turn.q).invert());
      wing.rotation.x = Math.atan2(-turn.s.y, turn.s.z);
    }
  });
  const body = useMemo(() => turned([[0.0, 0.5], [2.5, 0.501], [2.56, 0.56], [2.56, 1.28], [2.5, 1.32], [2.5, 3.32], [2.56, 3.36], [2.56, 4.2], [2.46, 4.3], [1.72, 4.52], [0, 4.521]], 72), []);
  const white = useMemo(() => paint({ color: [0.76, 0.75, 0.71], roughness: 0.42, grime: 0.18, extra: `
      float aa = atan(vPad.y, vPad.x) / 6.2831853 + 0.5;
      // Radiators: smooth white panels in the middle, foil at the aft end.
      float fin = (0.5 - abs(fract(aa * 16.0) - 0.5)) * 6.2831853 * 2.5 / 16.0;
      float mid = step(1.32, vPad.z) * step(vPad.z, 3.32);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.10, 0.11, 0.12), mid * (1.0 - smoothstep(0.012, 0.016 + fwidth(fin), fin)));
      float foil = step(4.21, vPad.z);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.55, 0.38, 0.16) * (0.75 + 0.6 * fine.b), foil);` }), []);
  const metal = useMemo(() => paint({ color: [0.32, 0.33, 0.35], roughness: 0.38, metalness: 0.75, grime: 0.3 }), []);
  const dark = useMemo(() => paint({ color: [0.06, 0.062, 0.068], roughness: 0.4, metalness: 0.65, grime: 0.3 }), []);
  const bell = useMemo(() => { const g = turned([[0.24, 4.45], [0.3, 4.6], [0.52, 4.95], [0.78, 5.35], [0.98, 5.8]], 40); return g; }, []);
  const cells = useMemo(() => new THREE.MeshStandardMaterial({ map: solarTexture(), roughness: 0.24, metalness: 0.45 }), []);
  const backing = useMemo(() => paint({ color: [0.38, 0.33, 0.24], roughness: 0.6, metalness: 0.2 }), []);
  const parts = useMemo(() => {
    const kit = new Steelwork();
    for (let q = 0; q < 4; q += 1) {
      // Clusters of small thrusters, and the pipes that feed them.
      const a = q * (Math.PI / 2);
      const c = Math.cos(a);
      const s = Math.sin(a);
      kit.box(0.34, 0.34, 0.42, c * 2.66, s * 2.66, 3.78);
      for (const [dx, dy, dz] of [[0, 0, 0.32], [0, 0, -0.32], [-s * 0.3, c * 0.3, 0], [s * 0.3, -c * 0.3, 0]]) kit.pipe([[c * 2.76, s * 2.76, 3.78], [c * 2.86 + dx, s * 2.86 + dy, 3.78 + dz]], 0.055, 8);
      kit.pipe([[Math.cos(a + 0.35) * 2.6, Math.sin(a + 0.35) * 2.6, 0.7], [Math.cos(a + 0.35) * 2.6, Math.sin(a + 0.35) * 2.6, 4.2]], 0.035, 6);
    }
    // The clamp that holds the capsule.
    for (let i = 0; i < 6; i += 1) { const a = (i / 6) * Math.PI * 2 + 0.26; kit.beam([Math.cos(a) * 2.5, Math.sin(a) * 2.5, 0.6], [Math.cos(a) * 2.82, Math.sin(a) * 2.82, 0.16], 0.1); }
    return kit.build();
  }, []);
  const booms = useMemo(() => {
    const kit = new Steelwork();
    kit.pipe([[2.5, 0, 3.0], [3.72, 0, 3.5]], 0.045, 8);
    kit.pipe([[2.5, 0, 4.0], [3.72, 0, 3.5]], 0.045, 8);
    kit.beam([3.72, -0.92, 3.5], [3.72, 0.92, 3.5], 0.07);
    return kit.build();
  }, []);
  return (
    <group>
      <mesh geometry={body} material={white} castShadow receiveShadow />
      <mesh geometry={parts} material={metal} castShadow />
      <mesh geometry={bell} material={dark}><primitive attach="material" object={dark} side={THREE.DoubleSide} /></mesh>
      {arrays && WINGS.map((angle, i) => (
        <group key={angle} rotation={[0, 0, angle]}>
          <mesh geometry={booms} material={metal} />
          <group ref={(node) => { wings.current[i] = node; }} position={[3.76, 0, 3.5]}>
            {[0, 1, 2].map((panel) => (
              <group key={panel} position={[1.12 + panel * 2.28, 0, 0]}>
                <mesh position={[0, 0, 0.022]} material={cells} castShadow><planeGeometry args={[2.2, 1.9]} /></mesh>
                <mesh position={[0, 0, -0.022]} rotation={[0, Math.PI, 0]} material={backing}><planeGeometry args={[2.2, 1.9]} /></mesh>
              </group>
            ))}
          </group>
        </group>
      ))}
    </group>
  );
}

// The whole craft as it travels. `apart` moves the module away (metres); `arrays` is false while the
// solar wings are still folded under the launch fairing.
export function EntryVehicle({ heat, char, apart, module = true, arrays = true, sun }: { heat: Signal; char: Signal; apart?: Signal; module?: boolean; arrays?: boolean; sun?: THREE.Vector3 }) {
  const cruise = useRef<THREE.Group>(null);
  useFrame(() => {
    if (!cruise.current || !apart) return;
    const k = apart.current;
    cruise.current.visible = k < 900;
    cruise.current.position.set(k * 0.1, -k * 0.16, k);
    cruise.current.rotation.set(k * 0.012, k * 0.02, k * 0.015);
  });
  return (
    <group>
      <HeatShield heat={heat} char={char} />
      <Backshell char={char} />
      {module && <group ref={cruise}><CruiseModule arrays={arrays} sun={sun} /></group>}
    </group>
  );
}
