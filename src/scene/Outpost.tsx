import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import type { Terrain } from './terrain';
import type { ModuleKind, OutpostModule } from '../mission/settlement';
import type { Translator } from '../i18n';
import { moduleName } from '../i18n/format';
import { BatteryModel, BermModel, DrillModel, FissionModel, GreenhouseModel, HabitatModel, LifeSupportModel, SolarModel, WaterModel } from './outpostModels';
import { Rover } from './Rover';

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

export function Astronauts({ center, visible }: { center: [number, number]; visible: boolean }) {
  return visible ? <group>{[0, 1].map((i) => <Astronaut key={i} index={i} center={center} />)}</group> : null;
}

function Astronaut({ index, center }: { index: number; center: [number, number] }) {
  const person = useRef<THREE.Group>(null);
  const phase = index * 2.8;
  useFrame(({ clock }) => {
    if (!person.current) return;
    // Short EVA patrol along the habitat's front, inside the berm line.
    const t = clock.getElapsedTime() * 0.32 + phase;
    person.current.position.set(center[0] + Math.sin(t) * 2.4, Math.abs(Math.sin(clock.getElapsedTime() * 2.3 + phase)) * 0.04, center[1] + 2.15 + index * 0.3);
    person.current.rotation.y = Math.cos(t) > 0 ? Math.PI / 2 : -Math.PI / 2;
  });
  return (
    <group ref={person}>
      <mesh position={[0, 0.75, 0]} castShadow>
        <capsuleGeometry args={[0.2, 0.42, 4, 8]} />
        <meshStandardMaterial color="#dbd9cf" roughness={0.72} />
      </mesh>
      <mesh position={[0, 1.18, 0.02]} castShadow>
        <sphereGeometry args={[0.19, 16, 12]} />
        <meshStandardMaterial color="#ede5d2" metalness={0.15} roughness={0.4} />
      </mesh>
      <mesh position={[0, 1.18, 0.16]}>
        <sphereGeometry args={[0.13, 12, 10]} />
        <meshStandardMaterial color="#c79c4f" metalness={0.8} roughness={0.2} />
      </mesh>
      <mesh position={[0, 0.85, -0.22]} castShadow>
        <boxGeometry args={[0.32, 0.4, 0.16]} />
        <meshStandardMaterial color="#cfccc2" roughness={0.7} />
      </mesh>
      {[-0.11, 0.11].map((x) => (
        <mesh key={x} position={[x, 0.25, 0.02]} castShadow>
          <cylinderGeometry args={[0.07, 0.08, 0.48, 8]} />
          <meshStandardMaterial color="#d7d4c9" roughness={0.75} />
        </mesh>
      ))}
    </group>
  );
}
