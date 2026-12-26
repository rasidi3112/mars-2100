import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import type { Terrain } from './terrain';
import type { ModuleKind, OutpostModule } from '../mission/settlement';
import type { Translator } from '../i18n';
import { moduleName } from '../i18n/format';
import { BatteryModel, BermModel, DrillModel, FissionModel, GreenhouseModel, HabitatModel, LifeSupportModel, SolarModel, WaterModel } from './outpostModels';
import { Person, type Pose } from './Person';
import { Rover } from './Rover';
import { buildBody } from './crewBody';

export interface ModuleVisualState {
  powered: boolean;
  storm: boolean;
  panelDust: number;
  charge: number;
  warning: boolean;
  shelter: boolean;
  cleaning: boolean;
  anchor: [number, number];
}

function WarningBeacon() {
  const lamp = useRef<THREE.MeshBasicMaterial>(null);
  useFrame(({ clock }) => { if (lamp.current) lamp.current.opacity = 0.35 + (Math.sin(clock.getElapsedTime() * 5) + 1) * 0.3; });
  return (
    <group position={[0, 2.75, 0]}>
      <mesh><sphereGeometry args={[0.11, 10, 8]} /><meshBasicMaterial ref={lamp} color="#ff5148" transparent opacity={0.7} /></mesh>
      <pointLight color="#ff5148" intensity={1.2} distance={4} />
    </group>
  );
}

const LABEL_HEIGHT: Partial<Record<ModuleKind, number>> = { habitat: 3.7, greenhouse: 2.9, fission: 4.1, drill: 2.9, shield: 1.6 };

export function Building({ module, terrain, visual, selected, onSelect, tr }: { tr: Translator; module: OutpostModule; terrain: Terrain; visual: ModuleVisualState; selected: boolean; onSelect: () => void }) {
  const group = useRef<THREE.Group>(null);
  const born = useRef<number | null>(null);
  useFrame(({ clock }, delta) => {
    if (!group.current) return;
    born.current ??= clock.getElapsedTime();
    const age = clock.getElapsedTime() - born.current;
    const grow = Math.min(1, age / 0.9);
    const eased = 1 - Math.pow(1 - grow, 3);
    const pulse = selected ? 1.03 : 1;
    group.current.scale.setScalar(THREE.MathUtils.damp(group.current.scale.x, Math.max(0.02, eased) * pulse, 10, delta));
    if (module.kind === 'rover') {
      const working = module.active;
      const cleaning = working && visual.cleaning;
      const t = clock.getElapsedTime() * (cleaning ? 0.42 : 0.14);
      const cx = working ? (cleaning ? visual.anchor[0] : 23) : module.position[0];
      const cz = working ? (cleaning ? visual.anchor[1] : 1.5) : module.position[1];
      const radius = cleaning ? 3.1 : 6.2;
      const x = working ? cx + Math.sin(t) * radius : cx;
      const z = working ? cz + Math.cos(t) * (cleaning ? radius : 7.5) : cz;
      group.current.position.x = THREE.MathUtils.damp(group.current.position.x, x, cleaning ? 1.4 : 0.8, delta);
      group.current.position.z = THREE.MathUtils.damp(group.current.position.z, z, cleaning ? 1.4 : 0.8, delta);
      // It points where it drives, and leans with the ground under its wheels.
      const p = group.current.position;
      const turn = working ? Math.atan2(Math.sin(t) * (cleaning ? radius : 7.5), Math.cos(t) * radius) : 0.5;
      const gap = Math.atan2(Math.sin(turn - group.current.rotation.y), Math.cos(turn - group.current.rotation.y));
      group.current.rotation.y += gap * (1 - Math.exp(-delta * 1.6));
      const fx = Math.cos(group.current.rotation.y);
      const fz = -Math.sin(group.current.rotation.y);
      const front = terrain.height(p.x + fx * 0.9, p.z + fz * 0.9);
      const rear = terrain.height(p.x - fx * 0.9, p.z - fz * 0.9);
      const left = terrain.height(p.x + fz * 0.75, p.z - fx * 0.75);
      const right = terrain.height(p.x - fz * 0.75, p.z + fx * 0.75);
      p.y = (front + rear + left + right) / 4;
      group.current.rotation.order = 'YZX';
      group.current.rotation.z = Math.atan2(front - rear, 1.8);
      group.current.rotation.x = Math.atan2(left - right, 1.5);
    }
  });
  const [x, z] = module.position;
  const y = terrain.height(x, z);
  const content = (() => {
    switch (module.kind) {
      case 'habitat': return <HabitatModel lit={visual.powered} level={module.level} shelter={visual.shelter} />;
      case 'solar': return <SolarModel powered={visual.powered} storm={visual.storm} panelDust={visual.panelDust} />;
      case 'life-support': return <LifeSupportModel powered={visual.powered} warning={visual.warning} />;
      case 'water': return <WaterModel powered={visual.powered} />;
      case 'greenhouse': return <GreenhouseModel powered={visual.powered} compact={module.variant === 'compact'} />;
      case 'battery': return <BatteryModel charge={visual.charge} />;
      case 'shield': return <BermModel />;
      case 'rover': return <Rover brushing={module.active && visual.cleaning} />;
      case 'fission': return <FissionModel powered={visual.powered} />;
      case 'drill': return <DrillModel powered={visual.powered} />;
    }
  })();
  const labelHeight = LABEL_HEIGHT[module.kind] ?? 2.3;
  const live = visual.powered && !visual.warning;
  return (
    <group ref={group} position={[x, y, z]} scale={0.02}>
      <group
        onClick={(event) => { event.stopPropagation(); onSelect(); }}
        onPointerOver={(event) => { event.stopPropagation(); document.body.style.cursor = 'pointer'; }}
        onPointerOut={() => { document.body.style.cursor = 'auto'; }}
      >
        {content}
        {selected && (
          <mesh position={[0, 0.06, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <ringGeometry args={[module.kind === 'habitat' || module.kind === 'shield' ? 6.2 : 1.9, module.kind === 'habitat' || module.kind === 'shield' ? 6.4 : 2.05, 64]} />
            <meshBasicMaterial color="#ffd09a" transparent opacity={0.9} side={THREE.DoubleSide} depthWrite={false} />
          </mesh>
        )}
      </group>
      {visual.warning && (module.kind === 'habitat' || module.kind === 'life-support') && <WarningBeacon />}
      {module.kind !== 'shield' && (
        <Html position={[0, labelHeight, 0]} center distanceFactor={22} style={{ pointerEvents: 'none' }}>
          <div className={'scene-label' + (selected ? ' scene-label-selected' : '') + (visual.warning ? ' scene-label-critical' : '') + (!visual.powered ? ' scene-label-off' : '')}>
            <span className={'scene-label-dot' + (live ? ' is-live' : '')} />
            {moduleName(tr, module)}
          </div>
        </Html>
      )}
    </group>
  );
}

// Cables lie on the ground from power sources and loads to the habitat.
export function PowerCables({ modules, terrain }: { modules: OutpostModule[]; terrain: Terrain }) {
  const habitat = modules.find((module) => module.kind === 'habitat');
  const geometries = useMemo(() => {
    if (!habitat) return [];
    return modules
      .filter((module) => ['solar', 'fission', 'drill', 'battery'].includes(module.kind))
      .map((module) => {
        const [ax, az] = module.position;
        const [bx, bz] = habitat.position;
        const steps = Math.max(4, Math.ceil(Math.hypot(bx - ax, bz - az) / 1.5));
        const points = Array.from({ length: steps + 1 }, (_, i) => {
          const f = i / steps;
          const x = ax + (bx - ax) * f + Math.sin(f * Math.PI) * 0.6;
          const z = az + (bz - az) * f;
          return new THREE.Vector3(x, terrain.height(x, z) + 0.05, z);
        });
        return { id: module.id, geometry: new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), steps * 2, 0.045, 5, false) };
      });
  }, [modules, terrain, habitat]);
  return <group>{geometries.map(({ id, geometry }) => <mesh key={id} geometry={geometry} receiveShadow><meshStandardMaterial color="#2f2a27" roughness={0.8} /></mesh>)}</group>;
}

// Two of the crew outside: beside the lander on the first day, later along the front of the habitat.
export function Astronauts({ center, terrain, visible, small, beside }: { center: [number, number]; terrain: Terrain; visible: boolean; small: boolean; beside: 'lander' | 'habitat' }) {
  const body = useMemo(() => buildBody('surface', small ? 0.022 : 0.0155), [small]);
  useEffect(() => () => body.dispose(), [body]);
  const poses = useMemo<Pose[]>(() => [0, 1].map(() => ({ visible: false, x: 0, y: 0, z: 0, heading: 0, stride: 0, pace: 0, climb: 0, wave: 0, talk: 0, glance: 0 })), []);
  useFrame(({ clock }) => {
    const now = clock.getElapsedTime();
    poses.forEach((pose, i) => {
      pose.visible = visible;
      if (!visible) return;
      const [px, pz] = [pose.x, pose.z];
      if (beside === 'habitat' || i === 1) {
        // Back and forth, slower than on Earth: with a third of the weight a step lasts longer.
        const t = now * 0.24 + i * 2.8;
        const [cx, cz, reach, gap] = beside === 'habitat' ? [center[0], center[1], 2.5, i ? 5.2 : 2.25] /* one inside the soil wall, one outside */ : [center[0] - 1.4, center[1] + 1.6, 1.9, 4.6];
        pose.x = cx + Math.sin(t) * reach;
        pose.z = cz + gap + Math.sin(t * 2) * 0.22;
        const along = Math.cos(t);
        pose.heading = (Math.PI / 2) * Math.tanh(along * 4);
        pose.pace = THREE.MathUtils.smoothstep(Math.abs(along), 0.04, 0.4) * 0.8;
        pose.stride += (Math.hypot(pose.x - px, pose.z - pz) / 1.5) * Math.PI * 2 * (px === 0 && pz === 0 ? 0 : 1);
        pose.glance = 0.12 * Math.sin(now * 0.6 + i);
      } else {
        // The first one down looks around, and waves now and then.
        pose.x = center[0] - 3.6;
        pose.z = center[1] + 5.4;
        pose.heading = -0.35 + 0.22 * Math.sin(now * 0.21);
        pose.glance = 0.45 * Math.sin(now * 0.37);
        const beat = now % 16;
        pose.wave = beat > 11 && beat < 14.4 ? (beat - 11 < 3 ? beat - 11 : (14.4 - beat) * 0.8) : 0;
      }
      pose.y = terrain.height(pose.x, pose.z);
    });
  });
  return <group>{poses.map((pose, i) => <Person key={i} pose={pose} outfit="surface" geometry={body} />)}</group>;
}
