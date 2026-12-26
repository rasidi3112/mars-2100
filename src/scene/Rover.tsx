import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { Steelwork, paint } from './padKit';

// The crew's working rover: it fetches, carries and brushes the dust off the solar panels.
//
// Conceptual, but it stands on what every rover NASA has driven on Mars stands on: six metal wheels
// with ridges, hung on rockers and bogies, so that all six keep touching uneven ground without a
// single spring. It is two thirds the size of Perseverance.
//
// Frame: x forward, y up; the wheels touch y = 0.

const WHEEL = 0.25;
const WHEELS: [number, number][] = [[0.92, 0.74], [0.0, 0.78], [-0.92, 0.74]]; // x, z of one side

const lathe = (points: [number, number][], segments: number) => new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), segments);

function build() {
  const turn = new THREE.Matrix4();
  // One wheel, axle along z: a thin drum with 24 bent ridges and six springy spokes.
  const wheel = new Steelwork();
  const side = new THREE.Matrix4().makeRotationX(Math.PI / 2);
  wheel.add(lathe([[WHEEL - 0.028, -0.11], [WHEEL - 0.014, -0.115], [WHEEL - 0.008, -0.06], [WHEEL - 0.004, 0], [WHEEL - 0.008, 0.06], [WHEEL - 0.014, 0.115], [WHEEL - 0.028, 0.11]], 40), 0, 0, 0, side.clone());
  for (let i = 0; i < 24; i += 1) {
    const a = (i / 24) * Math.PI * 2;
    const at = (z: number, bend: number): [number, number, number] => [Math.cos(a + bend) * (WHEEL - 0.004), Math.sin(a + bend) * (WHEEL - 0.004), z];
    wheel.pipe([at(-0.11, 0), at(-0.035, 0.05), at(0.035, -0.05), at(0.11, 0)], 0.009, 4);
  }
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    wheel.pipe([[Math.cos(a) * 0.06, Math.sin(a) * 0.06, 0.02], [Math.cos(a + 0.5) * 0.14, Math.sin(a + 0.5) * 0.14, 0.03], [Math.cos(a + 0.62) * 0.235, Math.sin(a + 0.62) * 0.235, 0]], 0.012, 5);
  }
  wheel.add(new THREE.CylinderGeometry(0.07, 0.07, 0.15, 18), 0, 0, 0, side.clone());

  // Rockers and bogies, both sides, with the bar that ties them together over the body.
  const legs = new Steelwork();
  for (const s of [-1, 1]) {
    const z = s * 0.6;
    const hub = (i: number): [number, number, number] => [WHEELS[i][0], WHEEL, s * (WHEELS[i][1] - 0.13)];
    legs.pipe([hub(0), [WHEELS[0][0], 0.5, z], [0.62, 0.66, z], [0.12, 0.72, z], [-0.44, 0.52, z]], 0.032, 10);
    legs.pipe([hub(1), [0, 0.42, z], [-0.44, 0.52, z], [-0.86, 0.46, z], [WHEELS[2][0], 0.42, z], hub(2)], 0.028, 10);
    for (const [x, y] of [[0.12, 0.72], [-0.44, 0.52]]) legs.add(new THREE.CylinderGeometry(0.06, 0.06, 0.13, 16), x, y, z, side.clone());
    for (const i of [0, 2]) legs.add(new THREE.CylinderGeometry(0.05, 0.05, 0.16, 14), WHEELS[i][0], 0.5, z); // steering
  }
  legs.beam([0.12, 1.06, -0.62], [0.12, 1.06, 0.62], 0.05, 0.03);
  for (const s of [-1, 1]) legs.pipe([[0.12, 1.06, s * 0.6], [0.12, 0.74, s * 0.6]], 0.018, 6);

  // Body: a warm box for the electronics under a white deck.
  const body = new Steelwork();
  body.block(-0.78, 0.7, 0.56, 0.9, -0.44, 0.44);
  body.block(-0.86, 0.78, 0.9, 0.945, -0.52, 0.52);
  body.face([0.7, 0.56, 0.44], [0.86, 0.66, 0.36], [0.86, 0.86, 0.36], [0.7, 0.9, 0.44]);
  body.face([0.86, 0.66, 0.36], [0.86, 0.66, -0.36], [0.86, 0.86, -0.36], [0.86, 0.86, 0.36]);
  body.face([0.86, 0.66, -0.36], [0.7, 0.56, -0.44], [0.7, 0.9, -0.44], [0.86, 0.86, -0.36]);
  body.face([0.86, 0.86, 0.36], [0.86, 0.86, -0.36], [0.7, 0.9, -0.44], [0.7, 0.9, 0.44]);
  body.face([0.7, 0.56, -0.44], [0.86, 0.66, -0.36], [0.86, 0.66, 0.36], [0.7, 0.56, 0.44]);

  // On the deck: crates under straps, antennas, the mast with the cameras.
  const load = new Steelwork();
  load.block(-0.8, -0.32, 0.945, 1.2, -0.42, 0.02);
  load.block(-0.76, -0.36, 0.945, 1.13, 0.07, 0.44);
  const fine = new Steelwork();
  for (const x of [-0.68, -0.44]) { fine.beam([x, 0.95, -0.43], [x, 1.215, -0.43], 0.03, 0.012); fine.beam([x, 1.208, -0.43], [x, 1.208, 0.03], 0.03, 0.012); fine.beam([x, 1.215, 0.03], [x, 0.95, 0.03], 0.03, 0.012); }
  fine.pipe([[0.52, 0.94, 0.3], [0.52, 1.72, 0.3]], 0.035, 12);
  fine.pipe([[0.52, 1.72, 0.3], [0.52, 1.8, 0.3]], 0.05, 12, true);
  fine.pipe([[-0.1, 0.94, -0.34], [-0.1, 1.42, -0.34]], 0.012, 6);
  fine.add(new THREE.CylinderGeometry(0.045, 0.045, 0.2, 14), -0.1, 1.5, -0.34);
  fine.pipe([[0.18, 0.94, -0.3], [0.18, 1.14, -0.3]], 0.022, 8);
  // The arm, folded over the front, with the brush for the panels.
  fine.pipe([[0.84, 0.76, -0.2], [0.98, 0.76, -0.2]], 0.055, 12, true);
  fine.pipe([[0.98, 0.76, -0.2], [1.2, 1.08, -0.2]], 0.036, 10);
  fine.pipe([[1.2, 1.08, -0.2], [1.3, 0.62, -0.05]], 0.03, 10);
  fine.add(new THREE.SphereGeometry(0.05, 14, 10), 1.2, 1.08, -0.2);
  fine.add(new THREE.SphereGeometry(0.046, 14, 10), 0.98, 0.76, -0.2);
  const brush = new Steelwork();
  brush.add(new THREE.CylinderGeometry(0.075, 0.075, 0.46, 22), 1.31, 0.56, 0.02, side.clone());
  const head = new Steelwork();
  head.block(0.43, 0.63, 1.8, 1.94, 0.1, 0.5);
  head.block(0.44, 0.66, 1.94, 1.955, 0.08, 0.52);
  const plate = new THREE.CylinderGeometry(0.19, 0.19, 0.03, 6);
  plate.applyMatrix4(turn.makeRotationZ(0.62)).translate(0.18, 1.2, -0.3);
  head.add(plate);
  const eyes = new Steelwork();
  for (const z of [0.18, 0.3, 0.42]) eyes.add(new THREE.CylinderGeometry(z === 0.3 ? 0.048 : 0.036, z === 0.3 ? 0.048 : 0.036, 0.03, 20), 0.64, 1.87, z, new THREE.Matrix4().makeRotationZ(Math.PI / 2));
  for (const z of [-0.28, 0.28]) eyes.add(new THREE.CylinderGeometry(0.034, 0.034, 0.02, 16), 0.868, 0.78, z, new THREE.Matrix4().makeRotationZ(Math.PI / 2));
  return { wheel: wheel.build(), legs: legs.build(), body: body.build(), load: load.build(), fine: fine.build(), brush: brush.build(), head: head.build(), eyes: eyes.build() };
}

const DUSTY = `
      // Dust settles on what faces up and is thrown over what is low.
      float settled = clamp(vPadN.y, 0.0, 1.0) * 0.34 + clamp((0.62 - vPad.y) * 0.9, 0.0, 0.5);
      diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.21, 0.108), settled * (0.45 + 0.9 * fine.r));`;

export function Rover({ brushing }: { brushing: boolean }) {
  const root = useRef<THREE.Group>(null);
  const wheels = useRef<THREE.InstancedMesh>(null);
  const drum = useRef<THREE.Mesh>(null);
  const parts = useMemo(build, []);
  const look = useMemo(() => {
    const tread = paint({ color: [0.24, 0.235, 0.225], roughness: 0.46, metalness: 0.75, grime: 0.6, extra: 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.36, 0.21, 0.108), 0.35 + 0.4 * fine.r);' });
    tread.side = THREE.DoubleSide;
    return {
      tread,
      metal: paint({ color: [0.44, 0.44, 0.43], roughness: 0.38, metalness: 0.7, grime: 0.35, extra: DUSTY }),
      white: paint({ color: [0.76, 0.75, 0.71], roughness: 0.48, grime: 0.25, panels: [0.52, 0.5], seam: 0.006, extra: DUSTY }),
      crate: paint({ color: [0.60, 0.21, 0.055], roughness: 0.62, grime: 0.35, panels: [0.5, 0.28], seam: 0.008, extra: DUSTY }),
      bristle: paint({ color: [0.09, 0.085, 0.08], roughness: 0.95, grime: 0.6 }),
      glass: new THREE.MeshStandardMaterial({ color: '#0b1219', roughness: 0.08, metalness: 0.5 }),
    };
  }, []);
  const v = useMemo(() => ({ now: new THREE.Vector3(), last: new THREE.Vector3(), started: false, roll: 0, m: new THREE.Matrix4(), t: new THREE.Matrix4(), ahead: new THREE.Vector3(), q: new THREE.Quaternion() }), []);
  useFrame((_, delta) => {
    if (!root.current || !wheels.current) return;
    // The wheels turn by as much as the rover has moved, never on the spot.
    root.current.getWorldPosition(v.now);
    if (v.started) {
      v.ahead.set(1, 0, 0).applyQuaternion(root.current.getWorldQuaternion(v.q));
      v.roll -= THREE.MathUtils.clamp(v.now.sub(v.last).dot(v.ahead), -0.5, 0.5) / WHEEL;
      v.now.add(v.last);
    }
    v.started = true;
    v.last.copy(v.now);
    v.t.makeRotationZ(v.roll);
    let i = 0;
    for (const s of [-1, 1]) for (const [x, z] of WHEELS) { v.m.makeTranslation(x, WHEEL, s * z).multiply(v.t); wheels.current.setMatrixAt(i, v.m); i += 1; }
    wheels.current.instanceMatrix.needsUpdate = true;
    if (drum.current && brushing) drum.current.position.y = -0.04 + Math.sin(performance.now() * 0.012) * 0.012 * Math.min(1, delta * 60);
  });
  return (
    <group ref={root}>
      <instancedMesh ref={wheels} args={[parts.wheel, look.tread, 6]} castShadow frustumCulled={false} />
      <mesh geometry={parts.legs} material={look.metal} castShadow />
      <mesh geometry={parts.body} material={look.white} castShadow receiveShadow />
      <mesh geometry={parts.load} material={look.crate} castShadow receiveShadow />
      <mesh geometry={parts.fine} material={look.metal} castShadow />
      <mesh ref={drum} geometry={parts.brush} material={look.bristle} castShadow />
      <mesh geometry={parts.head} material={look.white} castShadow />
      <mesh geometry={parts.eyes} material={look.glass} />
    </group>
  );
}
