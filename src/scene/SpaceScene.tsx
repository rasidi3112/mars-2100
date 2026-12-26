import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { Html, Stars } from '@react-three/drei';
import * as THREE from 'three';
import { SITES, type SiteId } from '../mission/sites';
import { STAGE_SECONDS, type LandingStage } from '../mission/landingMachine';
import { EntryVehicle } from './entryVehicle';
import { EARTH_RADIUS, SUN_DIRECTION, approachDurations, approachLive, filmStart, launchHold } from './approachLive';
import { EarthLaunch, alignEarth, siteOnGlobe } from './EarthLaunch';
import { LaunchGlobe } from './LaunchGlobe';
import { useGlobeMaps } from './earthData';
import type { LaunchSiteId } from '../mission/launchSites';
import { LaunchSite } from './LaunchSite';
import { MarsGlobe } from './MarsGlobe';
import { useMarsGround } from './marsData';

export const PLANET_RADIUS = 100;
const SPACE_SUN = SUN_DIRECTION;
const cold = { current: -60 };
const ZERO = { current: 0 };

// Same convention as THREE.SphereGeometry: u = (lon + 180) / 360, v = (90 − lat) / 180.
export function latLonToVector(lat: number, lon: number, radius: number) {
  const u = (lon + 180) / 360;
  const v = (90 - lat) / 180;
  const phi = u * Math.PI * 2;
  const theta = v * Math.PI;
  return new THREE.Vector3(-radius * Math.cos(phi) * Math.sin(theta), radius * Math.cos(theta), radius * Math.sin(phi) * Math.sin(theta));
}

function Planet({ stage, focusSite, onFocusSite }: { stage: LandingStage; focusSite: SiteId | null; onFocusSite?: (id: SiteId) => void }) {
  const outer = useRef<THREE.Group>(null);
  const inner = useRef<THREE.Group>(null);
  const markers = useMemo(() => SITES.map((site) => ({ site, position: latLonToVector(site.lat, site.lon, PLANET_RADIUS * 1.003) })), []);

  useFrame((_, delta) => {
    if (!outer.current || !inner.current) return;
    const site = SITES.find((item) => item.id === focusSite) ?? SITES[0];
    const p = latLonToVector(site.lat, site.lon, 1);
    const yaw = -Math.atan2(p.x, p.z);
    const lat = (site.lat * Math.PI) / 180;
    if (stage === 'SITE_SELECT') {
      inner.current.rotation.y = dampAngle(inner.current.rotation.y, yaw, 2.2, delta);
      outer.current.rotation.x = THREE.MathUtils.damp(outer.current.rotation.x, lat * 0.85, 2.2, delta);
    } else {
      inner.current.rotation.y += delta * 0.012;
      outer.current.rotation.x = THREE.MathUtils.damp(outer.current.rotation.x, 0.18, 1, delta);
    }
  });

  return (
    <group ref={outer}>
      <group ref={inner}>
        <MarsGlobe radius={PLANET_RADIUS} sun={SPACE_SUN} />
        {stage === 'SITE_SELECT' && markers.map(({ site, position }) => (
          <group key={site.id} position={position.toArray()}>
            <mesh lookAt={[0, 0, 0]}>
              <ringGeometry args={[1.6, 2.05, 40]} />
              <meshBasicMaterial color={site.id === focusSite ? '#ffd8a6' : '#f0e3d2'} transparent opacity={site.id === focusSite ? 0.95 : 0.55} side={THREE.DoubleSide} depthWrite={false} />
            </mesh>
            <Html center distanceFactor={140} zIndexRange={[5, 0]}>
              <button className={'globe-marker' + (site.id === focusSite ? ' is-focus' : '')} onClick={() => onFocusSite?.(site.id)} aria-pressed={site.id === focusSite}>
                <i>{SITE_LETTERS[site.id]}</i>{site.name}
              </button>
            </Html>
          </group>
        ))}
      </group>
    </group>
  );
}

const SITE_LETTERS: Record<SiteId, string> = { jezero: 'A', utopia: 'B', elysium: 'C' };

const dampAngle = (current: number, target: number, lambda: number, delta: number) => {
  let diff = (target - current) % (Math.PI * 2);
  if (diff > Math.PI) diff -= Math.PI * 2;
  if (diff < -Math.PI) diff += Math.PI * 2;
  return current + diff * (1 - Math.exp(-lambda * delta));
};

// The panel is on the right, or on the left in right-to-left languages; the globe takes the other side.
const panelSide = () => (document.documentElement.dir === 'rtl' ? -1 : 1);

// Building a launch site takes a moment. While the player steps through the list, only the site
// they stay on is prepared, so the globe keeps turning smoothly.
function useSettled(id: LaunchSiteId, browsing: boolean) {
  const [settled, setSettled] = useState(id);
  useEffect(() => {
    if (settled === id) return;
    const timer = window.setTimeout(() => setSettled(id), browsing ? 1500 : 0);
    return () => window.clearTimeout(timer);
  }, [id, settled, browsing]);
  return settled;
}

interface SpaceProps {
  stage: LandingStage;
  launchSite: LaunchSiteId;
  onFocusLaunch?: (id: LaunchSiteId) => void;
  leaving: boolean;
  focusSite: SiteId | null;
  onFocusSite?: (id: SiteId) => void;
  run: number;
  reducedMotion: boolean;
  onComplete: (stage: LandingStage, run: number) => void;
}

// LAUNCH_SELECT frames the Earth globe, then dives toward the chosen launch site.
// APPROACH is three pictures in one stage: Earth departure, a compressed transit, then the cruise closing on Mars.
// SITE_SELECT frames the Mars globe. The landing itself is another scene (MarsLanding).
export function SpaceScene({ stage, launchSite, onFocusLaunch, leaving, focusSite, onFocusSite, run, reducedMotion, onComplete }: SpaceProps) {
  const { maps: globe } = useGlobeMaps();
  const padSite = useSettled(launchSite, stage === 'LAUNCH_SELECT' && !leaving);
  // The globe comes first; the launch site is built a moment later, while the player reads.
  const [calm, setCalm] = useState(false);
  useEffect(() => { const timer = window.setTimeout(() => setCalm(true), 1200); return () => window.clearTimeout(timer); }, []);
  const prepared = calm || leaving || stage !== 'LAUNCH_SELECT';
  // The maps of the landing site in view are fetched ahead, once the launch film no longer needs the
  // connection, so that the landing can start without a wait.
  const [away, setAway] = useState(false);
  useMarsGround(stage === 'SITE_SELECT' || (stage === 'APPROACH' && away) ? focusSite : null);
  const craft = useRef<THREE.Group>(null);
  const earthGroup = useRef<THREE.Group>(null);
  const marsFrame = useRef<THREE.Group>(null);
  const stars = useRef<THREE.Group>(null);
  const time = useRef(0);
  const stageKey = useRef('');
  const done = useRef('');
  const look = useMemo(() => new THREE.Vector3(), []);
  const earthAligned = useRef(false);
  const picture = useRef('');
  const sunLight = useRef<THREE.DirectionalLight>(null);
  const waited = useRef(0);
  const globeTurn = useRef<{ yaw: number; tilt: number } | null>(null);
  const dive = useRef({ time: 0, from: new THREE.Vector3(), look: new THREE.Vector3() });
  const target = useMemo(() => new THREE.Vector3(), []);

  useLayoutEffect(() => {
    if (stage === 'APPROACH') approachLive.rolling = false;
  }, [stage, run]);

  useLayoutEffect(() => {
    const departing = stage === 'APPROACH';
    const choosing = stage === 'LAUNCH_SELECT';
    if (earthGroup.current) {
      if (!choosing) {
        alignEarth(earthGroup.current, launchSite);
        earthGroup.current.scale.setScalar(1);
        earthAligned.current = true;
      }
      earthGroup.current.visible = departing || choosing;
    }
    if (marsFrame.current) marsFrame.current.visible = !departing && !choosing;
    if (craft.current) craft.current.visible = !departing && !choosing;
    if (departing) approachLive.launchProgress = 0;
  }, [stage, launchSite]);

  useFrame(({ camera, size }, delta) => {
    const key = stage + ':' + run;
    if (stageKey.current !== key) {
      stageKey.current = key;
      time.current = stage === 'APPROACH' && filmStart !== null ? filmStart : 0;
      waited.current = 0;
      if (stage === 'APPROACH') approachLive.segment = 'earth';
    }
    // The film waits a moment for the launch-coast imagery, so it does not open on a blank ground.
    const waiting = stage === 'APPROACH' && time.current === 0 && !approachLive.mapsReady && waited.current < 4;
    if (waiting) waited.current += delta;
    // The film may drop to 10 frames a second before it starts to run slow.
    else if (!(stage === 'APPROACH' && launchHold !== null)) time.current += Math.min(delta, stage === 'APPROACH' ? 0.1 : 0.05);
    if (stage === 'APPROACH' && !waiting) approachLive.rolling = true;
    const t = time.current;
    const ease = (x: number) => x * x * (3 - 2 * x);

    if (stage === 'LAUNCH_SELECT') {
      const earth = earthGroup.current;
      if (sunLight.current) sunLight.current.intensity = 3.1;
      if (!earth) return;
      earth.visible = true;
      earth.position.set(0, 0, 0);
      earth.scale.setScalar(PLANET_RADIUS / EARTH_RADIUS);
      // The globe stands beside the panel (above it on tall screens) and turns the site in focus
      // toward the camera, north always up.
      const portrait = size.width / size.height < 1;
      const frame = portrait ? target.set(0, -62, 0) : target.set(48 * panelSide(), 4, 0);
      const away = portrait ? 390 : 335;
      const p = siteOnGlobe(launchSite);
      const yaw = Math.atan2(frame.x, away) - Math.atan2(p.x, p.z);
      const tilt = Math.asin(p.y) * 0.8 - frame.y / away;
      const first = globeTurn.current === null;
      const turned = globeTurn.current ?? { yaw: yaw - 0.9, tilt: tilt + 0.12 };
      turned.yaw = dampAngle(turned.yaw, yaw, reducedMotion ? 40 : 2.1, delta);
      turned.tilt = THREE.MathUtils.damp(turned.tilt, tilt, reducedMotion ? 40 : 2.1, delta);
      globeTurn.current = turned;
      earth.rotation.set(turned.tilt, turned.yaw, 0, 'XYZ');
      if (!leaving) {
        dive.current.time = 0;
        if (first) { camera.position.set(frame.x, frame.y, away + (reducedMotion ? 0 : 110)); look.copy(frame); }
        else { camera.position.lerp(frame.clone().setZ(away), 1 - Math.exp(-delta * 1.7)); look.lerp(frame, 1 - Math.exp(-delta * 2)); }
        camera.lookAt(look);
        return;
      }
      // Confirmed: fall toward the site. A cloud-white fade (see App) hides the cut to the pad.
      if (dive.current.time === 0) { dive.current.from.copy(camera.position); dive.current.look.copy(look); }
      dive.current.time += Math.min(delta, 0.05);
      const k = Math.min(1, dive.current.time / (reducedMotion ? 0.3 : STAGE_SECONDS.LAUNCH_SELECT));
      const site = earth.localToWorld(p.clone().multiplyScalar(EARTH_RADIUS));
      if (!reducedMotion) {
        camera.position.lerpVectors(dive.current.from, site.clone().multiplyScalar(1.1), Math.pow(k, 2.3));
        look.lerpVectors(dive.current.look, site, ease(Math.min(1, k * 1.6)));
      }
      camera.lookAt(look);
      if (k >= 1 && done.current !== key) { done.current = key; onComplete('LAUNCH_SELECT', run); }
      return;
    }

    if (stage !== 'APPROACH') {
      if (marsFrame.current) {
        marsFrame.current.visible = true;
        marsFrame.current.position.set(0, 0, 0);
        marsFrame.current.scale.setScalar(1);
      }
      if (earthGroup.current) earthGroup.current.visible = false;
      if (stars.current) stars.current.visible = true;
      if (sunLight.current) sunLight.current.intensity = 5;
    }

    if (stage === 'APPROACH') {
      const durations = approachDurations(reducedMotion);
      const prelude = durations.earth + durations.transit;
      const segment = t < durations.earth ? 'earth' : t < prelude ? 'transit' : 'mars';
      const pictureChanged = picture.current !== segment;
      picture.current = segment;
      approachLive.segment = segment;
      if (segment !== 'earth' && !away) setAway(true);
      // The launch scene brings its own sun, with shadows.
      if (sunLight.current) sunLight.current.intensity = segment === 'earth' ? 0 : 5;
      if (earthGroup.current && !earthAligned.current) {
        alignEarth(earthGroup.current, launchSite);
        earthAligned.current = true;
      }
      if (segment === 'earth' || segment === 'transit') {
        const local = segment === 'earth' ? t / durations.earth : (t - durations.earth) / durations.transit;
        const earth = earthGroup.current;
        const mars = marsFrame.current;
        const ship = craft.current;
        if (stars.current) stars.current.visible = segment !== 'earth';
        if (segment === 'earth') {
          // The launch from the pad is its own scene (LaunchSite); it drives the camera.
          if (earth) earth.visible = false;
          if (mars) mars.visible = false;
          if (ship) ship.visible = false;
          approachLive.launchProgress = Math.min(1, local);
        } else {
          const u = ease(Math.min(1, local));
          if (earth) {
            earth.visible = true;
            earth.position.lerpVectors(new THREE.Vector3(0, 0, 0), new THREE.Vector3(-230, 28, -40), u);
            earth.scale.setScalar(THREE.MathUtils.lerp(1, 0.11, u));
          }
          if (mars) {
            mars.visible = true;
            mars.position.lerpVectors(new THREE.Vector3(220, 36, -30), new THREE.Vector3(0, 0, 0), u);
            mars.scale.setScalar(THREE.MathUtils.lerp(0.24, 1, u));
          }
          if (ship) {
            ship.visible = true;
            ship.scale.setScalar(2.4);
            const end = new THREE.Vector3(24, 18, 620).add(mars?.position ?? new THREE.Vector3());
            ship.position.lerpVectors(new THREE.Vector3(150, 78, 110), end, u);
            ship.lookAt(mars?.position ?? new THREE.Vector3());
          }
          const camEnd = (ship?.position ?? new THREE.Vector3(24, 18, 620)).clone().add(new THREE.Vector3(-15, 5, 24));
          const cam = new THREE.Vector3(-40, 70, 360).lerp(camEnd, u * u);
          if (pictureChanged || local < 0.04 || u > 0.97) camera.position.copy(cam);
          else camera.position.lerp(cam, 1 - Math.exp(-delta * 2.2));
          const between = (earth?.position ?? new THREE.Vector3()).clone().lerp(mars?.position ?? new THREE.Vector3(220, 36, -30), 0.42);
          const closingLook = (ship?.position ?? new THREE.Vector3()).clone().lerp(new THREE.Vector3(), 0.16);
          look.copy(between).lerp(closingLook, u * u);
          camera.lookAt(look);
        }
        return;
      }
      if (marsFrame.current) {
        marsFrame.current.visible = true;
        marsFrame.current.position.set(0, 0, 0);
        marsFrame.current.scale.setScalar(1);
      }
      if (earthGroup.current) earthGroup.current.visible = false;
      if (stars.current) stars.current.visible = true;
      if (craft.current) {
        craft.current.visible = true;
        craft.current.scale.setScalar(0.7);
      }
      const p = ease(Math.min(1, (t - prelude) / STAGE_SECONDS.APPROACH));
      const craftPos = new THREE.Vector3().lerpVectors(new THREE.Vector3(24, 18, 620), new THREE.Vector3(10, 22, 250), p);
      craft.current?.position.copy(craftPos);
      craft.current?.lookAt(0, 0, 0);
      const camPos = craftPos.clone().add(new THREE.Vector3(-15 + p * 3, 5 + p * 2, 24 - p * 4));
      if (pictureChanged || p < 0.02) camera.position.copy(camPos);
      else camera.position.lerp(camPos, 1 - Math.exp(-delta * 3));
      look.lerpVectors(craftPos, new THREE.Vector3(0, 0, 0), 0.16 + p * 0.14);
      camera.lookAt(look);
      if (p >= 1 && done.current !== key) { done.current = key; onComplete('APPROACH', run); }
    } else if (stage === 'SITE_SELECT') {
      // Frame the globe beside the site panel (desktop) or above it (portrait screens).
      const portrait = size.width / size.height < 1;
      const frame = portrait ? new THREE.Vector3(0, -62, 0) : new THREE.Vector3(48 * panelSide(), 4, 0);
      craft.current?.position.lerp(new THREE.Vector3(-120, 60, 210), 1 - Math.exp(-delta * 1.5));
      craft.current?.lookAt(0, 0, 0);
      camera.position.lerp(frame.clone().setZ(portrait ? 390 : 335), 1 - Math.exp(-delta * 1.6));
      look.lerp(frame, 1 - Math.exp(-delta * 2));
      camera.lookAt(look);
    }
  });

  return (
    <group>
      <color attach="background" args={['#030304']} />
      <group ref={stars}>
        <Stars radius={900} depth={300} count={2600} factor={14} saturation={0.05} fade speed={0.15} />
      </group>
      <ambientLight intensity={0.035} />
      <directionalLight ref={sunLight} position={SPACE_SUN.clone().multiplyScalar(500).toArray()} intensity={3.1} color="#fff6ea" />
      <group ref={marsFrame}>
        <Planet stage={stage} focusSite={focusSite} onFocusSite={onFocusSite} />
      </group>
      <group ref={earthGroup}>
        <EarthLaunch maps={globe} siteId={launchSite} />
        {stage === 'LAUNCH_SELECT' && <LaunchGlobe focus={launchSite} still={reducedMotion} leaving={leaving} onFocus={onFocusLaunch} />}
      </group>
      {prepared && <LaunchSite active={stage === 'APPROACH'} siteId={padSite} reducedMotion={reducedMotion} globe={globe.day} weather={globe.clouds} />}
      <group ref={craft} position={[24, 18, 620]} scale={0.7}>
        <EntryVehicle heat={cold} char={ZERO} sun={SPACE_SUN} />
      </group>
    </group>
  );
}
