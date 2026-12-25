import { Suspense, useEffect, useMemo, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { isSpaceStage, type LandingStage, type LandingState } from './mission/landingMachine';
import { siteById, type SiteId } from './mission/sites';
import type { HabitatPad, SettlementState } from './mission/settlement';
import { SpaceScene } from './scene/SpaceScene';
import { MarsLanding, type CameraFocus } from './scene/MarsLanding';
import type { Translator } from './i18n';
import { uiScaleFor } from './hud/uiScale';
import { captureMode } from './scene/approachLive';
import { edlLive } from './mission/edl';
import type { LaunchSiteId } from './mission/launchSites';

export type { CameraFocus } from './scene/MarsLanding';
export type { ModuleKind, OutpostModule } from './mission/settlement';

export interface WorldSceneProps {
  landing: LandingState;
  // The launch site in focus while the player chooses one.
  focusLaunch: LaunchSiteId;
  onFocusLaunch?: (id: LaunchSiteId) => void;
  focusSite: SiteId | null;
  onFocusSite?: (id: SiteId) => void;
  // Translator from the app; 3D labels render in their own React roots, so text is passed in.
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
  // −1..1 lateral nudge during the touchdown steering check. Visual only.
  steer: number;
}

// The mission panel covers part of the view (left side on wide screens, bottom on
// portrait screens), so the projection centre is shifted to keep the subject clear of it.
function PanelViewOffset({ active }: { active: boolean }) {
  const { camera, size } = useThree();
  useEffect(() => {
    const perspective = camera as THREE.PerspectiveCamera;
    if (active && size.width / size.height < 0.9) perspective.setViewOffset(size.width, size.height, 0, size.height * 0.2, size.width, size.height);
    else if (active && size.width > 900) perspective.setViewOffset(size.width, size.height, -170, 0, size.width, size.height);
    else perspective.clearViewOffset();
    perspective.updateProjectionMatrix();
  }, [active, camera, size.width, size.height]);
  return null;
}

// Development only: ?capture stops the render loop and hands the clock to window.captureStep(dt),
// so a script can render a film frame by frame at a fixed rate, however slow the machine is.
const CAPTURE = captureMode;

function CaptureClock() {
  const advance = useThree((state) => state.advance);
  useEffect(() => {
    let time = 0;
    const target = window as unknown as { captureStep?: (dt: number) => number; edlLive?: typeof edlLive; };
    target.edlLive = edlLive;
    target.captureStep = (dt: number) => { time += dt; advance(time); return time; };
    return () => { delete target.captureStep; };
  }, [advance]);
  return null;
}

// Keeps the picture smooth on any device: the render resolution steps down when frames get slow
// (older phones, integrated graphics) and back up when there is headroom. The ceiling is lower on
// small screens, where extra pixels cost battery and are hard to see.
function AdaptiveResolution() {
  const setDpr = useThree((state) => state.setDpr);
  const state = useRef({ frames: 0, time: 0, scale: 1, steady: 0 });
  const size = useThree((three) => three.size);
  const ceiling = useMemo(() => {
    const small = window.matchMedia('(max-width: 800px), (max-height: 500px)').matches;
    // A scaled interface (see uiScale) draws the canvas smaller or larger on screen than its layout
    // size; the resolution follows, so one canvas pixel still lands on about one screen pixel.
    const scale = uiScaleFor(window.innerWidth, window.innerHeight);
    return Math.min(window.devicePixelRatio || 1, CAPTURE ? 2 : small ? 1.5 : 1.75) * scale;
    // Recomputed when the canvas is resized or the device is turned.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size.width, size.height]);
  // Development only: ?fullres keeps the full resolution, for screenshots on slow machines.
  const pinned = useMemo(() => CAPTURE || (Boolean(import.meta.env?.DEV) && new URLSearchParams(window.location.search).has('fullres')), []);
  useEffect(() => { setDpr(ceiling); }, [ceiling, setDpr]);
  useFrame((_, delta) => {
    const s = state.current;
    if (pinned || delta > 0.5) return; // a hidden tab or a long stall is not a measurement
    s.frames += 1;
    s.time += delta;
    if (s.time < 1.5) return;
    const fps = s.frames / s.time;
    s.frames = 0;
    s.time = 0;
    const floor = Math.min(ceiling, 0.7);
    let next = s.scale;
    if (fps < 34) { next = Math.max(floor / ceiling, s.scale * (fps < 22 ? 0.72 : 0.86)); s.steady = 0; }
    else if (fps > 54) { s.steady += 1; if (s.steady >= 3) { next = Math.min(1, s.scale * 1.1); s.steady = 0; } }
    else s.steady = 0;
    if (Math.abs(next - s.scale) > 0.01) { s.scale = next; setDpr(ceiling * next); }
  });
  return null;
}

function SceneContents(props: WorldSceneProps) {
  const { landing, focusSite } = props;
  const site = siteById(landing.siteId ?? focusSite);
  const space = isSpaceStage(landing.stage);
  return (
    <>
      {space ? (
        <SpaceScene stage={landing.stage} launchSite={landing.stage === 'LAUNCH_SELECT' && !landing.leaving ? props.focusLaunch : landing.launchSiteId} onFocusLaunch={props.onFocusLaunch} leaving={landing.leaving} focusSite={landing.siteId ?? focusSite ?? site.id} onFocusSite={props.onFocusSite} run={landing.run} reducedMotion={props.reducedMotion} onComplete={props.onStageComplete} />
      ) : (
        <MarsLanding landing={landing} siteId={site.id} tr={props.tr} settlement={props.settlement} storm={props.storm} selectedId={props.selectedId} reducedMotion={props.reducedMotion} overview={props.overview} onSelect={props.onSelect} onPadSelect={props.onPadSelect} onStageComplete={props.onStageComplete} focus={props.focus} steer={props.steer} />
      )}
      <PanelViewOffset active={landing.stage === 'POST_LANDING' || landing.stage === 'SETTLEMENT'} />
      <AdaptiveResolution />
      {CAPTURE && <CaptureClock />}
    </>
  );
}

export function WorldScene(props: WorldSceneProps) {
  useEffect(() => {
    const prevent = (event: Event) => event.preventDefault();
    document.addEventListener('contextmenu', prevent);
    return () => document.removeEventListener('contextmenu', prevent);
  }, []);
  return (
    <Canvas
      shadows
      frameloop={CAPTURE ? 'never' : 'always'}
      dpr={[1, 1.75]}
      // Measure the layout size, not the on-screen size: the interface may be CSS-scaled (uiScale),
      // and pointer positions are reported in layout pixels.
      resize={{ offsetSize: true }}
      camera={{ position: [24, 18, 640], fov: 42, near: 0.3, far: 9000 }}
      gl={{ antialias: true, alpha: false, powerPreference: 'high-performance' }}
      fallback={<div className="scene-startup">{props.tr.t('app.sceneUnavailable')}</div>}
      onPointerMissed={() => props.selectedId && props.onSelect(null)}
    >
      <Suspense fallback={<Html center><div className="scene-loading u">{props.tr.t('app.sceneRendering')}</div></Html>}>
        <SceneContents {...props} />
      </Suspense>
    </Canvas>
  );
}
