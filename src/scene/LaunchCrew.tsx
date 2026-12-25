import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { LAUNCH_STORY } from '../mission/launch';
import { ANKLE, ARMS_OUT, BONES, ELBOW_AXIS_L, ELBOW_AXIS_R, FINGERS, SHIN, THIGH, buildBody, createBones, type Outfit } from './crewBody';
import { ARM_HINGE } from './launchLayout';
import { rubber, whitePanel } from './padKit';
import type { Signal } from './entryVehicle';

// Four flight crew in pressure suits walk the access arm in single file, pass the closeout crew at
// the door of the White Room and climb through the hatch.

interface Pose {
  visible: boolean; x: number; z: number; heading: number;
  stride: number; // phase of the walk, radians
  pace: number; // 0 standing, 1 walking
  climb: number; // 0 upright, 1 bent double and stepping over the hatch sill
  wave: number; // seconds into a wave, 0 = none
  talk: number; // closeout crew: how far the arms are raised over the checklist
  glance: number; // turn of the head
}

const cloth = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.74, metalness: 0.02 });
const visor = new THREE.MeshStandardMaterial({ color: '#0a0f16', roughness: 0.06, metalness: 0.9, envMapIntensity: 1.6 });
const tablet = new THREE.MeshStandardMaterial({ color: '#0d1116', roughness: 0.25, metalness: 0.4 });
const X = new THREE.Vector3(1, 0, 0);

function Person({ pose, outfit, geometry }: { pose: Pose; outfit: Outfit; geometry: THREE.BufferGeometry }) {
  const root = useRef<THREE.Group>(null);
  const load = useRef<THREE.Group>(null);
  const flight = outfit === 'flight';
  const { mesh, bones } = useMemo(() => {
    const set = createBones();
    const body = new THREE.SkinnedMesh(geometry, cloth);
    body.add(set[0]);
    body.updateMatrixWorld(true);
    body.bind(new THREE.Skeleton(set));
    body.castShadow = true;
    body.receiveShadow = true;
    body.frustumCulled = false;
    return { mesh: body, bones: set };
  }, [geometry]);
  useEffect(() => {
    if (!flight) return;
    // The visor is a separate, mirror-dark shell on the front of the helmet.
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.146, 28, 18, Math.PI * 0.12, Math.PI * 0.76, Math.PI * 0.27, Math.PI * 0.36), visor);
    shell.position.set(0, 1.665 - 1.52, 0.012);
    shell.scale.set(0.985, 1.05, 1.06);
    bones[BONES.head].add(shell);
    return () => { bones[BONES.head].remove(shell); shell.geometry.dispose(); };
  }, [bones, flight]);
  useEffect(() => () => { mesh.skeleton.dispose(); }, [mesh]);
  const hand = useMemo(() => new THREE.Vector3(), []);
  const elbow = useMemo(() => new THREE.Quaternion(), []);

  useFrame(({ clock }) => {
    const group = root.current;
    if (!group) return;
    group.visible = pose.visible;
    if (!pose.visible) return;
    const time = clock.getElapsedTime() + pose.x * 7 + pose.z;
    const { stride: p, pace, climb } = pose;
    const breath = Math.sin(time * 1.5) * 0.012;
    // Legs. Each foot is on the ground while it travels backward; the knee folds as it comes forward.
    let lowest = 1;
    [BONES.legL, BONES.legR].forEach((bone, i) => {
      const q = p + i * Math.PI;
      const hip = pace * -(0.09 + 0.39 * Math.sin(q)) - climb * (i ? 0.35 : 1.35);
      const knee = pace * (0.12 + 0.86 * Math.max(0, Math.cos(q + 0.42)) ** 1.6) + climb * (i ? 0.5 : 1.5) + 0.03;
      bones[bone].rotation.set(hip, 0, (i ? -1 : 1) * 0.015);
      bones[bone + 1].rotation.x = knee;
      const toeOff = pace * Math.max(0, -Math.sin(q + 0.2)) * 0.45;
      bones[bone + 2].rotation.x = -(hip + knee) * 0.86 + toeOff;
      const y = THIGH * (1 - Math.cos(hip)) + SHIN * (1 - Math.cos(hip + knee)) - toeOff * 0.06;
      lowest = Math.min(lowest, y);
    });
    // The hips sink until the lower foot touches the floor.
    bones[BONES.hips].position.y = 0.94 - Math.max(lowest, 0) + ANKLE * 0.02 + climb * 0.34;
    bones[BONES.hips].rotation.set(climb * 0.5, pace * Math.sin(p) * 0.09, pace * Math.cos(p) * 0.035);
    bones[BONES.spine].rotation.set(0.03 * pace + climb * 0.4, -pace * Math.sin(p) * 0.06, -pace * Math.cos(p) * 0.03);
    bones[BONES.chest].rotation.set(0.02 + breath + climb * 0.35, -pace * Math.sin(p) * 0.1, 0);
    bones[BONES.head].rotation.set(-0.03 - climb * 0.5 + pose.talk * 0.22, pose.glance + pace * Math.sin(p) * 0.05, 0);
    // Arms swing against the legs. The right hand carries the cooling unit and swings less.
    const down = ARMS_OUT - (flight ? 0.19 : 0.13);
    const swing = pace * Math.sin(p) * 0.42;
    const waving = pose.wave > 0 ? THREE.MathUtils.smoothstep(pose.wave, 0, 0.35) : 0;
    bones[BONES.armL].rotation.set(THREE.MathUtils.lerp(swing - climb * 0.9 - pose.talk * 0.5, -0.25, waving), pose.talk * 0.3, THREE.MathUtils.lerp(-down, 1.62, waving));
    elbow.setFromAxisAngle(ELBOW_AXIS_L, THREE.MathUtils.lerp(0.22 + pace * 0.16 + climb * 0.5 + pose.talk * 1.25, 0.5, waving));
    bones[BONES.foreL].quaternion.copy(elbow);
    if (waving > 0) bones[BONES.foreL].rotateZ(waving * (0.55 + Math.sin(pose.wave * 8.5) * 0.42));
    bones[BONES.armR].rotation.set(-swing * (flight ? 0.35 : 1) - climb * 0.6 - pose.talk * 0.45, -pose.talk * 0.35, down);
    bones[BONES.foreR].quaternion.setFromAxisAngle(ELBOW_AXIS_R, (flight ? 0.1 : 0.22) + climb * 0.4 + pose.talk * (1.2 + Math.sin(time * 0.9) * 0.12));
    bones[BONES.handR].quaternion.setFromAxisAngle(X, 0);
    group.position.set(pose.x, 0, pose.z);
    group.rotation.y = pose.heading;
    // What the right hand carries hangs straight down from the fingers.
    if (load.current) {
      mesh.updateMatrixWorld(true);
      hand.set(-(FINGERS[0] - 0.42) * 0.62, -0.075, 0);
      bones[BONES.handR].localToWorld(hand);
      group.worldToLocal(hand);
      load.current.position.copy(hand);
      load.current.rotation.set(flight ? -swing * 0.12 : -0.9, 0, 0);
    }
  });
  return (
    <group ref={root}>
      <primitive object={mesh} />
      <group ref={load}>
        {flight ? (
          <>
            {/* Portable cooling unit: keeps the suit cool until it is plugged in inside the capsule. */}
            <mesh position={[0, -0.2, 0]} material={whitePanel} castShadow><boxGeometry args={[0.13, 0.24, 0.33]} /></mesh>
            <mesh position={[0, -0.33, 0]} material={rubber}><boxGeometry args={[0.135, 0.03, 0.335]} /></mesh>
            <mesh position={[0, -0.045, 0]} material={rubber}><torusGeometry args={[0.06, 0.012, 6, 14, Math.PI]} /></mesh>
          </>
        ) : (
          <mesh position={[0.17, 0.05, 0.03]} material={tablet} castShadow><boxGeometry args={[0.25, 0.012, 0.18]} /></mesh>
        )}
      </group>
    </group>
  );
}

const WALK_SPEED = 1.55; // metres per second
const WALK_GAP = 1.55;
const STEP_LENGTH = 1.42; // metres per full cycle of two steps

// Positions are in the access arm's own frame, so the crew ride along if it moves.
export function Crew({ story, small, hatchZ }: { story: Signal; small: boolean; hatchZ: number }) {
  const cx = -ARM_HINGE[0];
  const bodies = useMemo(() => {
    const step = small ? 0.021 : 0.0145;
    return { flight: buildBody('flight', step), closeoutA: buildBody('closeoutA', step), closeoutB: buildBody('closeoutB', step) };
  }, [small]);
  useEffect(() => () => { for (const geometry of Object.values(bodies)) geometry.dispose(); }, [bodies]);
  const flight = useMemo<Pose[]>(() => Array.from({ length: 4 }, (_, i) => ({ visible: true, x: cx + (i % 2 ? -0.07 : 0.07), z: 0, heading: 0, stride: 0, pace: 1, climb: 0, wave: 0, talk: 0, glance: 0 })), [cx]);
  const closeout = useMemo<Pose[]>(() => [
    { visible: true, x: cx - 0.86, z: 15.2, heading: Math.PI * 0.62, stride: 0, pace: 0, climb: 0, wave: 0, talk: 1, glance: 0 },
    { visible: true, x: cx - 1.25, z: 19.3, heading: Math.PI * 0.55, stride: 0, pace: 0, climb: 0, wave: 0, talk: 0.55, glance: 0 },
  ], [cx]);
  useFrame(() => {
    const s = story.current - LAUNCH_STORY.boarding;
    const boarding = story.current < LAUNCH_STORY.armRetract;
    flight.forEach((pose, i) => {
      // The leader steps into the White Room about 3 s in; each crew member follows WALK_GAP behind.
      const z = 16.4 - (3.1 - s) * WALK_SPEED - i * WALK_GAP;
      pose.visible = boarding && z < hatchZ + 0.9;
      pose.z = Math.max(0.6, z);
      pose.pace = z < 0.6 ? 0 : 1 - pose.climb * 0.8;
      pose.stride = (z / STEP_LENGTH) * Math.PI * 2 + i * 1.7;
      pose.climb = THREE.MathUtils.smoothstep(z, hatchZ - 1.15, hatchZ - 0.2);
      // The last one turns for a wave before stepping in.
      const turning = i === 3 && z > 13.1 && z < 15.6;
      pose.wave = turning ? (z - 13.1) / WALK_SPEED : 0;
      pose.heading = turning ? Math.sin(((z - 13.1) / 2.5) * Math.PI) * 0.62 : 0;
      pose.glance = turning ? pose.heading * 0.9 : i === 1 ? 0.12 : -0.05;
    });
    closeout.forEach((pose, i) => {
      pose.visible = boarding;
      pose.glance = Math.sin(s * 0.8 + i * 2) * 0.3 - (i ? 0.2 : 0);
    });
  });
  return (
    <group>
      {flight.map((pose, i) => <Person key={i} pose={pose} outfit="flight" geometry={bodies.flight} />)}
      <Person pose={closeout[0]} outfit="closeoutA" geometry={bodies.closeoutA} />
      <Person pose={closeout[1]} outfit="closeoutB" geometry={bodies.closeoutB} />
    </group>
  );
}
