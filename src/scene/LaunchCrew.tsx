import { useEffect, useMemo } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { LAUNCH_STORY } from '../mission/launch';
import { buildBody } from './crewBody';
import { ARM_HINGE } from './launchLayout';
import { Person, type Pose } from './Person';
import type { Signal } from './entryVehicle';

// Four flight crew in pressure suits walk the access arm in single file, pass the closeout crew at
// the door of the White Room and climb through the hatch.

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
