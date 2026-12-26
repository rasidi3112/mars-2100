import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import type { OrbitControls as OrbitControlsImpl } from 'three-stdlib';
import type { LandingStage, LandingState } from '../mission/landingMachine';
import { siteById, type SiteId } from '../mission/sites';
import { FLARE_SOL, LANDING_SPOTS, capacityOf, type HabitatPad, type SettlementState } from '../mission/settlement';
import type { Translator } from '../i18n';
import { useSmallScreen } from './earthData';
import { createNoiseTexture } from './launchTextures';
import { LandingFlight, cameraBearing, flightSignals } from './LandingFlight';
import { compass } from './marsAir';
import { useMarsGround, type MarsGroundData } from './marsData';
import { buildGroundGeometry, createGroundMaterial, marsColour } from './marsGround';
import { MarsRocks } from './MarsRocks';
import { MARS_TONE } from './marsLook';
import { MARS_SITES } from './marsSites';
import { MarsSky, MarsSunLight, useMarsLight, useMarsSurroundings } from './MarsSky';
import { createSoilTexture } from './marsSoil';
import { Astronauts, Building, PowerCables } from './Outpost';
import { padNoise } from './padKit';
import { StormDust } from './StormDust';
import { HabitatPads, ResourceMarker } from './SurfaceWorld';
import { createTerrain, type Terrain } from './terrain';

// Mars from the edge of space to the outpost: one place, one light, one scale (1 unit = 1 m).

export interface CameraFocus { key: string; x: number; z: number; distance: number }

export interface MarsLandingProps {
  landing: LandingState;
  siteId: SiteId;
  tr: Translator;
  settlement: SettlementState | null;
  storm: boolean;
  selectedId: string | null;
  reducedMotion: boolean;
  overview: boolean;
  onSelect: (id: string | null) => void;
  onPadSelect: (pad: HabitatPad) => void;
  onStageComplete: (stage: LandingStage, run: number) => void;
  focus: CameraFocus | null;
  steer: number;
}

const SETTLEMENT_CENTER = new THREE.Vector3(3, 2.2, -4);

// After the landing the player moves the camera. It is led to a good place first, and re-framed
// whenever the mission turns to something else.
function OutpostCamera({ landing, terrain, overview, reducedMotion, focus }: { landing: LandingState; terrain: Terrain; overview: boolean; reducedMotion: boolean; focus: CameraFocus | null }) {
  const controls = useRef<OrbitControlsImpl>(null);
  const stage = landing.stage;
  const state = useRef({ key: '', since: 0, focusKey: '', focusSince: -10 });
  const v = useMemo(() => ({ look: new THREE.Vector3(), wide: new THREE.Vector3(), target: new THREE.Vector3(), offset: new THREE.Vector3() }), []);
  const sunBearing = MARS_SITES[terrain.site.id].sun.bearing;
  useFrame(({ camera, clock, size }, rawDelta) => {
    const lens = camera as THREE.PerspectiveCamera;
    if (lens.fov !== 42 || lens.near !== 0.3) { lens.fov = 42; lens.near = 0.3; lens.far = 6.5e6; lens.updateProjectionMatrix(); }
    camera.up.set(0, 1, 0);
    const delta = Math.min(rawDelta, 0.05);
    const ctrl = controls.current;
    const s = state.current;
    const spot = LANDING_SPOTS[landing.trajectory ?? 'divert'];
    const ground = terrain.height(spot[0], spot[1]);
    const key = `${stage}:${landing.run}`;
    if (s.key !== key) {
      if (!s.key) v.look.set(spot[0], ground + 2.3, spot[1]);
      s.key = key;
      s.since = clock.getElapsedTime();
    }
    const elapsed = clock.getElapsedTime() - s.since;
    if (stage === 'POST_LANDING' || overview) {
      if (overview) v.wide.set(30, terrain.height(30, 34) + 24, 34);
      else {
        const a = cameraBearing(sunBearing) + 0.42;
        const away = size.width / size.height < 0.9 ? 31 : 20;
        v.wide.set(spot[0] + Math.sin(a) * away, 0, spot[1] - Math.cos(a) * away);
        v.wide.y = Math.max(ground + 3.4, terrain.height(v.wide.x, v.wide.z) + 2.2);
      }
      if (camera.position.distanceTo(v.wide) > 400) camera.position.copy(v.wide);
      if (elapsed < 4.5 || overview) {
        if (ctrl) ctrl.enabled = false;
        camera.position.lerp(v.wide, 1 - Math.exp(-delta * (reducedMotion ? 3 : 0.75)));
        v.target.set(spot[0], ground + 2.2, spot[1]);
        v.look.lerp(overview ? SETTLEMENT_CENTER : v.target, 1 - Math.exp(-delta * 1.4));
        camera.lookAt(v.look);
        if (ctrl) ctrl.target.copy(v.look);
        return;
      }
    }
    // Never let the camera sink into the ground.
    const floor = terrain.height(camera.position.x, camera.position.z) + 1.3;
    if (camera.position.y < floor) camera.position.y = floor;
    if (ctrl && !ctrl.enabled) { ctrl.target.copy(v.look.lengthSq() > 0 ? v.look : SETTLEMENT_CENTER); ctrl.enabled = true; ctrl.update(); }
    if (ctrl && stage === 'SETTLEMENT' && focus) {
      if (s.focusKey !== focus.key) {
        s.focusKey = focus.key;
        s.focusSince = clock.getElapsedTime();
        v.target.set(focus.x, terrain.height(focus.x, focus.z) + 1.5, focus.z);
        v.offset.copy(camera.position).sub(ctrl.target);
        const flat = Math.hypot(v.offset.x, v.offset.z) || 1;
        v.offset.set((v.offset.x / flat) * Math.cos(0.33), Math.sin(0.33), (v.offset.z / flat) * Math.cos(0.33)).multiplyScalar(focus.distance);
      }
      if (clock.getElapsedTime() - s.focusSince < 1.8) {
        const k = 1 - Math.exp(-delta * (reducedMotion ? 6 : 2.6));
        ctrl.target.lerp(v.target, k);
        camera.position.lerp(v.offset.clone().add(v.target), k);
        ctrl.update();
      }
    }
  });
  return (
    <OrbitControls ref={controls} makeDefault enabled={false} minDistance={7} maxDistance={95} maxPolarAngle={Math.PI * 0.485} minPolarAngle={0.2} enableDamping dampingFactor={0.07} rotateSpeed={0.6} zoomSpeed={0.8} panSpeed={0.7} />
  );
}

// The colours of the ground need the lowest and highest value of the photograph only once.
const groundTone = (id: SiteId) => { const [low, high] = MARS_SITES[id].photo[0]; return marsColour((low + high) / 2); };

function Scene({ props, data, small }: { props: MarsLandingProps; data: MarsGroundData | null; small: boolean }) {
  const { landing, settlement, storm, selectedId, onSelect, onPadSelect, siteId } = props;
  const gl = useThree((state) => state.gl);
  const site = siteById(siteId);
  const place = MARS_SITES[siteId];
  const direction = useMemo(() => compass(place.sun.bearing, place.sun.elevation), [place]);
  const light = useMarsLight(direction, place.dust);
  const tone = useMemo(() => groundTone(siteId), [siteId]);
  useMarsSurroundings(light, tone);
  const terrain = useMemo(() => createTerrain(site, data ? data.height : () => 0), [site, data]);
  const soil = useMemo(() => createSoilTexture(small ? 512 : 1024), [small]);
  const noise = useMemo(() => createNoiseTexture(512), []);
  useEffect(() => { padNoise.value = noise; }, [noise]);
  const geometry = useMemo(() => (data ? buildGroundGeometry(terrain.height, small) : null), [data, terrain, small]);
  const surface = useMemo(() => (data ? createGroundMaterial(data, soil, light.uniforms, small) : null), [data, soil, light, small]);
  useEffect(() => () => geometry?.dispose(), [geometry]);
  useEffect(() => () => surface?.material.dispose(), [surface]);
  useEffect(() => () => { soil.dispose(); noise.dispose(); }, [soil, noise]);
  const signals = useMemo(flightSignals, []);
  const shadowCentre = useMemo(() => new THREE.Vector3(), []);
  const stage = landing.stage;
  const resting = stage === 'POST_LANDING' || stage === 'SETTLEMENT';

  useEffect(() => {
    const before = { exposure: gl.toneMappingExposure, mapping: gl.toneMapping };
    gl.toneMapping = MARS_TONE;
    return () => { gl.toneMappingExposure = before.exposure; gl.toneMapping = before.mapping; };
  }, [gl, place]);

  useFrame(() => {
    if (surface) surface.own.uSkyLight.value.copy(light.sky);
    // High above the haze everything is brighter lit; the camera stops down.
    gl.toneMappingExposure = place.exposure * THREE.MathUtils.lerp(1, 0.8, signals.space.current);
    if (resting) { shadowCentre.set(3, 0, -3); signals.reach.current = 46; }
  });

  const showModules = settlement && !landing.replay && resting;
  const habitat = settlement?.modules.find((module) => module.kind === 'habitat');
  const critical = Boolean(settlement && (settlement.blackout || settlement.lastShed.includes('life-support') || settlement.resources.oxygen < 20 || settlement.resources.water < 15 || settlement.resources.habitat < 35));
  const flare = Boolean(settlement && settlement.sol >= FLARE_SOL - 1 && settlement.sol <= FLARE_SOL);

  return (
    <group>
      <MarsSky light={light} storm={storm ? 1 : 0} small={small} />
      <MarsSunLight light={light} focus={shadowCentre} reach={signals.reach} shadows small={small} fade={signals.space} />
      {geometry && surface && <mesh geometry={geometry} material={surface.material} receiveShadow frustumCulled={false} />}
      {data && <MarsRocks terrain={terrain} boulders={data.boulders} small={small} />}
      <LandingFlight landing={landing} height={terrain.height} light={light} ground={surface?.own ?? null} signals={signals} focus={shadowCentre} ready={data !== null} small={small} reducedMotion={props.reducedMotion} steer={props.steer} onStageComplete={props.onStageComplete} />
      {resting && <OutpostCamera landing={landing} terrain={terrain} overview={props.overview} reducedMotion={props.reducedMotion} focus={props.focus} />}
      <StormDust active={storm} reduced={props.reducedMotion} />
      <ResourceMarker tr={props.tr} terrain={terrain} visible={resting} />
      {showModules && settlement && (
        <group>
          {settlement.phase === 'HABITAT' && <HabitatPads tr={props.tr} terrain={terrain} onSelect={onPadSelect} chosen={settlement.habitatPad} />}
          <PowerCables modules={settlement.modules} terrain={terrain} />
          {settlement.modules.map((module) => {
            const shed = settlement.lastShed.includes(module.kind);
            const powered = module.kind === 'habitat' ? !settlement.blackout : module.kind === 'shield' || module.kind === 'battery' ? true : module.active && !shed;
            const solars = settlement.modules.filter((item) => item.kind === 'solar');
            const anchor: [number, number] = solars.length
              ? [solars.reduce((sum, item) => sum + item.position[0], 0) / solars.length, solars.reduce((sum, item) => sum + item.position[1], 0) / solars.length]
              : [20, 1.5];
            return (
              <Building
                key={module.id}
                tr={props.tr}
                module={module}
                terrain={terrain}
                selected={module.id === selectedId}
                onSelect={() => onSelect(module.id)}
                visual={{
                  powered, storm, panelDust: settlement.panelDust, charge: settlement.resources.energy / capacityOf(settlement),
                  warning: (module.kind === 'habitat' || module.kind === 'life-support') && critical,
                  shelter: settlement.flareResponse === 'shelter' && flare, cleaning: settlement.stormResponse === 'clean-panels', anchor,
                }}
              />
            );
          })}
          <Astronauts center={habitat ? habitat.position : LANDING_SPOTS[landing.trajectory ?? 'divert']} beside={habitat ? 'habitat' : 'lander'} terrain={terrain} small={small} visible={stage === 'SETTLEMENT' && !settlement.blackout && !(settlement.flareResponse === 'shelter' && flare)} />
        </group>
      )}
    </group>
  );
}

export function MarsLanding(props: MarsLandingProps) {
  const small = useSmallScreen();
  const data = useMarsGround(props.siteId);
  return <Scene props={props} data={data} small={small} />;
}
