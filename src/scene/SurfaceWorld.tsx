import { useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import type { Terrain } from './terrain';
import { HAB_PADS, RESOURCE_TARGET, type HabitatPad } from '../mission/settlement';
import type { Translator } from '../i18n';

// Marks on the ground that belong to the game, not to Mars: where the resources are and where the
// habitat may stand.

export function ResourceMarker({ terrain, visible, tr }: { terrain: Terrain; visible: boolean; tr: Translator }) {
  const [x, z] = RESOURCE_TARGET;
  const y = terrain.height(x, z);
  if (!visible) return null;
  return (
    <group position={[x, y + 0.05, z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]}>
        <ringGeometry args={[2.1, 2.3, 48]} />
        <meshBasicMaterial color="#e8c48f" transparent opacity={0.55} depthWrite={false} />
      </mesh>
      <Html position={[0, 1.2, 0]} center distanceFactor={22} style={{ pointerEvents: 'none' }}>
        <div className="scene-label scene-label-target u"><span className="scene-label-dot" />{tr.t('scene.resourceTarget')}</div>
      </Html>
    </group>
  );
}

export function HabitatPads({ terrain, onSelect, chosen, tr }: { terrain: Terrain; onSelect: (pad: HabitatPad) => void; chosen: HabitatPad | null; tr: Translator }) {
  const ring = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (ring.current) ring.current.children.forEach((child, i) => { child.scale.setScalar(1 + Math.sin(clock.getElapsedTime() * 2 + i) * 0.03); });
  });
  return (
    <group ref={ring}>
      {(Object.keys(HAB_PADS) as HabitatPad[]).map((pad) => {
        const [x, z] = HAB_PADS[pad];
        return (
          <group key={pad} position={[x, terrain.height(x, z) + 0.06, z]}>
            <mesh rotation={[-Math.PI / 2, 0, 0]} onClick={(event) => { event.stopPropagation(); onSelect(pad); }}
              onPointerOver={() => { document.body.style.cursor = 'pointer'; }} onPointerOut={() => { document.body.style.cursor = 'auto'; }}>
              <circleGeometry args={[4.4, 48]} />
              <meshBasicMaterial color={chosen === pad ? '#f3c48c' : '#e9dccb'} transparent opacity={chosen === pad ? 0.3 : 0.12} depthWrite={false} />
            </mesh>
            <mesh rotation={[-Math.PI / 2, 0, 0]}>
              <ringGeometry args={[4.3, 4.5, 64]} />
              <meshBasicMaterial color={chosen === pad ? '#ffcf96' : '#efe2d2'} transparent opacity={0.85} depthWrite={false} />
            </mesh>
            <Html position={[0, 1.4, 0]} center distanceFactor={22}>
              <button className={'pad-label u' + (chosen === pad ? ' is-chosen' : '')} onClick={() => onSelect(pad)}>
                {pad === 'plain' ? tr.t('habitat.padPlain') : tr.t('habitat.padOutcrop')}
              </button>
            </Html>
          </group>
        );
      })}
    </group>
  );
}
