import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { Steelwork, paint } from './padKit';
import { NOISE_GLSL } from './glsl';
import type { Signal } from './entryVehicle';

// The lander: a low, wide crew cabin on a ring of tanks and eight throttled engines (Perseverance's
// descent stage also had eight), standing on four legs. It is drawn to fit inside the capsule it
// arrives in, legs folded under it. Conceptual: no such craft exists, and one for four people would
// in truth be several times heavier (NASA's studies start at 20 tonnes of cargo).
//
// Frame: y is up, the footpads stand at y = 0.

export const STOWED_Y = 1.35; // this height of the lander lies in the plane of the capsule's edge
const LEGS = [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4];
export const FOOT_RADIUS = 3.75;
const HIP: [number, number] = [2.08, 1.72];
const UP = new THREE.Vector3(0, 1, 0);
const ease = (x: number) => { const t = Math.min(1, Math.max(0, x)); return t * t * (3 - 2 * t); };

const lathe = (points: [number, number][], segments = 64) => new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(Math.max(r, 1e-4), y)), segments);

function strut(mesh: THREE.Object3D | null, a: THREE.Vector3, b: THREE.Vector3, dir: THREE.Vector3) {
  if (!mesh) return;
  dir.subVectors(b, a);
  const length = Math.max(dir.length(), 1e-3);
  mesh.position.copy(a);
  mesh.quaternion.setFromUnitVectors(UP, dir.multiplyScalar(1 / length));
  mesh.scale.set(1, length, 1);
}

function nameplate() {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = '#262b30';
    ctx.font = '700 84px "Space Grotesk", Arial, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('MARS 2100', 256, 68);
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

const CABIN: [number, number][] = [[2.14, 1.98], [2.17, 2.04], [2.12, 2.74], [2.08, 2.84], [1.24, 3.8], [1.16, 3.87], [0.8, 4.06], [0.76, 4.1], [0.74, 4.42], [0.7, 4.46], [0, 4.48]];
const cabinRadius = (y: number) => (y < 2.74 ? 2.17 - (y - 2.04) * 0.0715 : y < 2.84 ? 2.12 - (y - 2.74) * 0.4 : 2.08 - (y - 2.84) * 0.875);
const onCabin = (angle: number, y: number, lift = 0): [number, number, number] => [Math.sin(angle) * (cabinRadius(y) + lift), y, Math.cos(angle) * (cabinRadius(y) + lift)];

function cabinPatch(angle: number, width: number, y0: number, y1: number, lift = 0.012) {
  const geometry = new THREE.PlaneGeometry(1, 1, 14, 2);
  const p = geometry.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i += 1) p.setXYZ(i, ...onCabin(angle + p.getX(i) * width, y0 + (p.getY(i) + 0.5) * (y1 - y0), lift));
  geometry.computeVertexNormals();
  return geometry;
}

// Exhaust in air a hundred times thinner than ours: it spreads wide the moment it leaves the bell and
// is almost invisible, a pale blue veil with a brighter core.
function plumeMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { uThrust: { value: 0 }, uTime: { value: 0 } },
    vertexShader: /* glsl */ `
      varying float vAlong; varying vec3 vN; varying vec3 vV; varying vec3 vP;
      uniform float uThrust;
      void main() {
        vAlong = uv.y;
        vec3 p = position;
        p.xz *= mix(0.7, 1.0, uThrust);
        p.y *= 0.35 + 0.65 * uThrust;
        vP = p;
        vec4 mv = modelViewMatrix * instanceMatrix * vec4(p, 1.0);
        vN = normalize(normalMatrix * mat3(instanceMatrix) * normal);
        vV = normalize(-mv.xyz);
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vAlong; varying vec3 vN; varying vec3 vV; varying vec3 vP;
      uniform float uThrust; uniform float uTime;
      ${NOISE_GLSL}
      void main() {
        float face = abs(dot(normalize(vN), normalize(vV)));
        float d = 1.0 - vAlong;
        float edge = pow(face, 1.6);
        float rush = 0.72 + 0.5 * vnoise(vec3(vP.x * 5.0, vP.y * 2.2 + uTime * 46.0, vP.z * 5.0));
        // Shock diamonds close to the bell.
        float knots = 0.5 + 0.5 * cos(d * 58.0);
        float core = exp(-d * 13.0) * (0.55 + 0.45 * knots);
        float veil = exp(-d * 3.4) * 0.034;
        // Added to the picture as it stands: screen colours, no tone curve.
        vec3 c = vec3(0.62, 0.74, 1.0) * veil + vec3(0.86, 0.90, 1.0) * core * 0.30;
        gl_FragColor = vec4(c * edge * rush * uThrust, 1.0);
      }`,
  });
}

const ENGINES = Array.from({ length: 8 }, (_, i) => Math.floor(i / 2) * (Math.PI / 2) + (i % 2 ? 0.17 : -0.17));

// `legs`: 0 folded, 1 out and locked. `press`: how far the legs give way (0..1).
// `unpacked`: how far the antennas on the roof are up.
export function MarsLander({ thrust, press, legs, unpacked, lightsOn }: { thrust: Signal; press: Signal; legs: Signal; unpacked: Signal; lightsOn: boolean }) {
  const antennas = useRef<THREE.Group>(null);
  const steps = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const struts = useRef<(THREE.Mesh | null)[]>([]);
  const feet = useRef<(THREE.Group | null)[]>([]);
  const plumes = useRef<THREE.InstancedMesh>(null);
  const v = useMemo(() => ({ hip: new THREE.Vector3(), foot: new THREE.Vector3(), knee: new THREE.Vector3(), side: new THREE.Vector3(), dir: new THREE.Vector3() }), []);

  const skin = useMemo(() => paint({ color: [0.8, 0.785, 0.74], roughness: 0.46, grime: 0.16, streaks: 0.12, extra: `
      float ang = atan(vPad.x, vPad.z) / 6.2831853 + 0.5;
      float rr = length(vPad.xz);
      float rib = (0.5 - abs(fract(ang * 16.0) - 0.5)) * 6.2831853 * rr / 16.0;
      float hoop = min(min(abs(vPad.y - 2.42), abs(vPad.y - 2.80)), min(abs(vPad.y - 3.30), abs(vPad.y - 3.84)));
      float line = min(rib, hoop);
      float seamed = 1.0 - smoothstep(0.005, 0.009 + fwidth(line), line);
      diffuseColor.rgb *= 0.95 + 0.08 * fract(sin(floor(ang * 16.0) * 12.9 + floor(vPad.y * 2.2) * 78.2) * 4375.85);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.25, 0.25, 0.24), seamed * 0.7);
      if (vPad.y > 2.05 && vPad.y < 2.13) diffuseColor.rgb = vec3(0.60, 0.17, 0.035);
      // Dust thrown up at the landing clings to the lower half.
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.40, 0.23, 0.115), clamp((2.5 - vPad.y) * 0.22, 0.0, 0.2) * (0.6 + fine.r));` }), []);
  const foil = useMemo(() => paint({ color: [0.62, 0.36, 0.11], roughness: 0.3, metalness: 0.85, grime: 0.5, extra: `
      // Crinkled gold film.
      vec3 q = vPad * 5.5;
      float crease = abs(texture2D(uPadNoise, q.xy * 0.13).r - 0.5) + abs(texture2D(uPadNoise, q.zy * 0.13 + 0.3).g - 0.5);
      diffuseColor.rgb *= 0.55 + 2.1 * crease;
      wear += crease * 0.5 - 0.1;` }), []);
  const metal = useMemo(() => paint({ color: [0.52, 0.52, 0.5], roughness: 0.34, metalness: 0.8, grime: 0.3 }), []);
  const dark = useMemo(() => { const m = paint({ color: [0.075, 0.076, 0.08], roughness: 0.42, metalness: 0.6, grime: 0.35 }); m.side = THREE.DoubleSide; return m; }, []);
  const pale = useMemo(() => { const m = paint({ color: [0.7, 0.69, 0.65], roughness: 0.55, grime: 0.2 }); m.side = THREE.DoubleSide; return m; }, []);
  const glass = useMemo(() => new THREE.MeshStandardMaterial({ color: '#0c151d', roughness: 0.06, metalness: 0.5, emissive: '#ffd9a0', emissiveIntensity: 0 }), []);
  const plate = useMemo(() => new THREE.MeshStandardMaterial({ map: nameplate(), transparent: true, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 }), []);
  const exhaust = useMemo(plumeMaterial, []);

  const parts = useMemo(() => {
    const cabin = lathe(CABIN, 80);
    const frame = new Steelwork();
    const corner = (i: number, r: number, y: number): [number, number, number] => { const a = (i / 8) * Math.PI * 2 + Math.PI / 8; return [Math.sin(a) * r, y, Math.cos(a) * r]; };
    for (let i = 0; i < 8; i += 1) {
      frame.beam(corner(i, 2.3, 1.93), corner(i + 1, 2.3, 1.93), 0.11);
      frame.beam(corner(i, 2.24, 1.5), corner(i + 1, 2.24, 1.5), 0.09);
      frame.beam(corner(i, 2.3, 1.93), corner(i, 2.24, 1.5), 0.08);
      frame.beam(corner(i, 2.24, 1.5), corner(i + 1, 2.3, 1.93), 0.045);
      if (i % 2) frame.beam(corner(i, 2.24, 1.5), [0, 1.46, 0], 0.08);
    }
    // Handrails, and a ring where the parachute was fixed.
    for (const a of [-0.32, 0.32]) frame.pipe([onCabin(a, 2.2, 0.0), onCabin(a, 2.22, 0.09), onCabin(a, 2.72, 0.09), onCabin(a, 2.74, 0)], 0.016, 6);
    frame.add(new THREE.TorusGeometry(0.62, 0.035, 8, 36), 0, 4.5, 0, new THREE.Matrix4().makeRotationX(Math.PI / 2));
    for (let q = 0; q < 4; q += 1) {
      // Attitude thrusters in fours.
      const a = q * (Math.PI / 2) + Math.PI / 4;
      const c = onCabin(a, 2.62, 0.1);
      frame.box(0.2, 0.2, 0.2, ...c);
      const side: [number, number] = [Math.cos(a), -Math.sin(a)];
      frame.pipe([c, [c[0], c[1] + 0.24, c[2]]], 0.034, 8);
      frame.pipe([c, [c[0], c[1] - 0.24, c[2]]], 0.034, 8);
      frame.pipe([c, [c[0] + side[0] * 0.24, c[1], c[2] + side[1] * 0.24]], 0.034, 8);
      frame.pipe([c, [c[0] - side[0] * 0.24, c[1], c[2] - side[1] * 0.24]], 0.034, 8);
    }
    const wrap = new Steelwork();
    for (let i = 0; i < 4; i += 1) { const a = LEGS[i]; wrap.add(new THREE.SphereGeometry(0.56, 28, 20), Math.sin(a) * 1.28, 1.6, Math.cos(a) * 1.28); }
    wrap.add(new THREE.CylinderGeometry(2.02, 1.92, 0.36, 8, 1), 0, 1.74, 0, new THREE.Matrix4().makeRotationY(Math.PI / 8));
    const bells = new Steelwork();
    const tilt = new THREE.Matrix4();
    const seat = new THREE.Matrix4();
    for (const a of ENGINES) {
      const g = lathe([[0.075, 0.5], [0.07, 0.4], [0.12, 0.3], [0.19, 0.14], [0.245, 0]], 22);
      g.applyMatrix4(tilt.makeRotationX(-0.2));
      g.applyMatrix4(seat.makeRotationY(a));
      bells.add(g, Math.sin(a) * 2.02, 0.98, Math.cos(a) * 2.02);
      bells.pipe([[Math.sin(a) * 1.94, 1.44, Math.cos(a) * 1.94], [Math.sin(a) * 1.86, 1.62, Math.cos(a) * 1.86]], 0.09, 10);
    }
    // Antennas, packed away until the lander stands. Built around their hinges.
    const dish = lathe([[0, 0.02], [0.16, 0.032], [0.32, 0.075], [0.44, 0.135]], 30);
    dish.applyMatrix4(tilt.makeRotationX(-0.75)).translate(0, 0.52, 0);
    // The ladder slides out from under the deck.
    const ladder = new Steelwork();
    for (const side of [-0.24, 0.24]) ladder.pipe([[side, 0, 0], [side, -1.5, 0.5]], 0.022, 6);
    for (let k = 0; k < 6; k += 1) { const f = (k + 0.5) / 6; ladder.pipe([[-0.24, -1.5 * f, 0.5 * f], [0.24, -1.5 * f, 0.5 * f]], 0.018, 6); }
    const mast = new Steelwork();
    mast.pipe([[0, 0, 0], [0, 0.5, 0]], 0.03, 8);
    const rod = new Steelwork();
    rod.pipe([[0, 0, 0], [0, 0.86, 0]], 0.018, 6);
    rod.add(new THREE.CylinderGeometry(0.06, 0.06, 0.26, 10), 0, 0.9, 0);
    const hatch = new Steelwork();
    const rim: [number, number, number][] = [];
    for (let i = 0; i <= 36; i += 1) { const t = (i / 36) * Math.PI * 2; const s = Math.sign(Math.cos(t)) * Math.pow(Math.abs(Math.cos(t)), 0.5); const u = Math.sign(Math.sin(t)) * Math.pow(Math.abs(Math.sin(t)), 0.5); rim.push(onCabin(s * 0.17, 2.4 + u * 0.32, 0.018)); }
    hatch.pipe(rim, 0.022, 6);
    hatch.pipe([onCabin(-0.06, 2.42, 0.05), onCabin(0.06, 2.42, 0.05)], 0.018, 6);
    return {
      cabin, frame: frame.build(), wrap: wrap.build(), bells: bells.build(), dish, mast: mast.build(), rodded: rod.build(), ladder: ladder.build(), hatch: hatch.build(),
      door: cabinPatch(0, 0.32, 2.1, 2.7, 0.008),
      windows: [cabinPatch(-0.62, 0.3, 2.98, 3.44), cabinPatch(0.62, 0.3, 2.98, 3.44), cabinPatch(Math.PI - 0.5, 0.24, 3.02, 3.36), cabinPatch(Math.PI + 0.5, 0.24, 3.02, 3.36)],
      names: [cabinPatch(1.35, 0.72, 2.2, 2.59, 0.014), cabinPatch(-1.35, 0.72, 2.2, 2.59, 0.014)],
      rod: new THREE.CylinderGeometry(0.075, 0.075, 1, 12).translate(0, 0.5, 0), sleeve: new THREE.CylinderGeometry(0.11, 0.11, 0.55, 14).translate(0, 0.275, 0), thin: new THREE.CylinderGeometry(0.042, 0.042, 1, 10).translate(0, 0.5, 0),
      pad: lathe([[0, 0.02], [0.3, 0.0], [0.47, 0.07], [0.5, 0.12], [0.47, 0.13], [0.14, 0.09], [0.1, 0.2], [0, 0.22]], 30),
      jet: (() => { const g = lathe([[0.2, 0], [0.42, -0.35], [0.72, -0.9], [1.12, -1.9], [1.5, -3.2], [1.8, -4.8]], 26); const uv = g.getAttribute('uv') as THREE.BufferAttribute; const p = g.getAttribute('position'); for (let i = 0; i < uv.count; i += 1) uv.setY(i, 1 + p.getY(i) / 4.8); return g; })(),
    };
  }, []);

  const placed = useRef(false);
  useFrame(({ clock }) => {
    const drop = press.current * 0.26;
    if (body.current) body.current.position.y = -drop;
    if (steps.current) { const down = ease(unpacked.current); steps.current.visible = down > 0.02; steps.current.scale.set(1, Math.max(down, 0.02), Math.max(down, 0.02)); }
    if (antennas.current) {
      const up = ease(unpacked.current);
      antennas.current.visible = up > 0.01;
      for (const child of antennas.current.children) { child.rotation.x = (1 - up) * -1.5; child.scale.setScalar(0.4 + 0.6 * up); }
    }
    const k = legs.current;
    const swing = k * k * (3 - 2 * k);
    LEGS.forEach((angle, i) => {
      const s = Math.sin(angle);
      const c = Math.cos(angle);
      // From tucked under the engines, through an arc, to standing wide.
      const turn = THREE.MathUtils.lerp(-2.78, -0.757, swing);
      const length = THREE.MathUtils.lerp(1.42, 2.27, Math.min(1, swing * 1.15));
      let r = HIP[0] + Math.cos(turn) * length;
      let y = HIP[1] + Math.sin(turn) * length;
      if (k >= 1) { r = FOOT_RADIUS; y = 0.14; }
      v.hip.set(s * HIP[0], HIP[1] - drop, c * HIP[0]);
      v.foot.set(s * r, y, c * r);
      strut(struts.current[i * 4], v.hip, v.foot, v.dir);
      const sleeve = struts.current[i * 4 + 1];
      if (sleeve) { sleeve.position.copy(v.hip); sleeve.quaternion.copy(struts.current[i * 4]!.quaternion); }
      v.knee.lerpVectors(v.hip, v.foot, 0.66);
      for (const side of [-1, 1]) {
        const a = angle + side * 0.44;
        v.side.set(Math.sin(a) * 2.2, 1.52 - drop, Math.cos(a) * 2.2);
        strut(struts.current[i * 4 + (side < 0 ? 2 : 3)], v.side, v.knee, v.dir);
      }
      const foot = feet.current[i];
      if (foot) { foot.position.set(v.foot.x, v.foot.y - 0.14, v.foot.z); foot.rotation.set(0, angle, 0); foot.rotateX((1 - swing) * -1.5); }
    });
    exhaust.uniforms.uThrust.value = thrust.current;
    exhaust.uniforms.uTime.value = clock.getElapsedTime();
    if (plumes.current) {
      plumes.current.visible = thrust.current > 0.01;
      if (!placed.current) {
        placed.current = true;
        const m = new THREE.Matrix4();
        ENGINES.forEach((a, i) => { m.makeRotationY(a).multiply(new THREE.Matrix4().makeRotationX(-0.2)); m.setPosition(Math.sin(a) * 2.02, 0.98, Math.cos(a) * 2.02); plumes.current!.setMatrixAt(i, m); });
        plumes.current.instanceMatrix.needsUpdate = true;
      }
    }
    glass.emissiveIntensity = lightsOn ? 0.55 : 0.06;
  });

  return (
    <group>
      <group ref={body}>
        <mesh geometry={parts.cabin} material={skin} castShadow receiveShadow />
        <mesh geometry={parts.frame} material={metal} castShadow receiveShadow />
        <mesh geometry={parts.wrap} material={foil} castShadow receiveShadow />
        <mesh geometry={parts.bells} material={dark} castShadow />
        <group ref={antennas}>
          <group position={[-0.78, 4.06, -0.42]}><mesh geometry={parts.dish} material={pale} castShadow /><mesh geometry={parts.mast} material={metal} castShadow /></group>
          <group position={[0.62, 4.08, -0.42]}><mesh geometry={parts.rodded} material={metal} castShadow /></group>
        </group>
        <group ref={steps} position={[0, 2.0, 2.36]}><mesh geometry={parts.ladder} material={metal} castShadow /></group>
        <mesh geometry={parts.door} material={metal} receiveShadow />
        <mesh geometry={parts.hatch} material={dark} />
        {parts.windows.map((geometry, i) => <mesh key={i} geometry={geometry} material={glass} />)}
        {parts.names.map((geometry, i) => <mesh key={i} geometry={geometry} material={plate} />)}
        <instancedMesh ref={plumes} args={[parts.jet, exhaust, 8]} frustumCulled={false} visible={false} />
      </group>
      {LEGS.map((angle, i) => (
        <group key={angle}>
          <mesh ref={(node) => { struts.current[i * 4] = node; }} geometry={parts.rod} material={metal} castShadow />
          <mesh ref={(node) => { struts.current[i * 4 + 1] = node; }} geometry={parts.sleeve} material={foil} castShadow />
          <mesh ref={(node) => { struts.current[i * 4 + 2] = node; }} geometry={parts.thin} material={metal} castShadow />
          <mesh ref={(node) => { struts.current[i * 4 + 3] = node; }} geometry={parts.thin} material={metal} castShadow />
          <group ref={(node) => { feet.current[i] = node; }}><mesh geometry={parts.pad} material={metal} castShadow receiveShadow /></group>
        </group>
      ))}
    </group>
  );
}
