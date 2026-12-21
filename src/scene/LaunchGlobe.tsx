import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { LAUNCH_SITES, type LaunchSite, type LaunchSiteId } from '../mission/launchSites';
import { EARTH_RADIUS } from './approachLive';
import { siteOnGlobe } from './EarthLaunch';

// What is drawn on the globe while the launch site is chosen: a marker for every site, the
// equator, and the first few thousand kilometres of the flight from the site in focus.
// The path is MODELLED: a great circle along the site's bearing, with its height exaggerated.

const DEG = Math.PI / 180;
const FORWARD = new THREE.Vector3(0, 0, 1);

function flightPath(site: LaunchSite) {
  const start = siteOnGlobe(site.id);
  const north = new THREE.Vector3(0, 1, 0).addScaledVector(start, -start.y).normalize();
  const east = new THREE.Vector3().crossVectors(north, start).normalize();
  const way = north.multiplyScalar(Math.cos(site.flight * DEG)).addScaledVector(east, Math.sin(site.flight * DEG));
  const points = Array.from({ length: 49 }, (_, i) => {
    const k = i / 48;
    const angle = k * 34 * DEG;
    const height = 1.002 + 0.075 * (1 - Math.pow(1 - k, 2.4));
    return start.clone().multiplyScalar(Math.cos(angle)).addScaledVector(way, Math.sin(angle)).multiplyScalar(EARTH_RADIUS * height);
  });
  return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 96, 0.22, 6, false);
}

const pathVertex = /* glsl */ `
  varying float vAlong;
  void main() {
    vAlong = uv.x;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const pathFragment = /* glsl */ `
  uniform float uTime;
  uniform float uGrown;
  varying float vAlong;
  void main() {
    if (vAlong > uGrown) discard;
    // The line fades out along the way, and a brighter stretch runs down it.
    float run = fract(uTime * 0.28);
    float bright = exp(-pow((vAlong - run) * 11.0, 2.0)) * (1.0 - run);
    float alpha = (1.0 - vAlong) * (0.62 + 0.9 * bright) * smoothstep(0.0, 0.02, vAlong);
    gl_FragColor = vec4(mix(vec3(1.0, 0.72, 0.42), vec3(1.0, 0.94, 0.84), bright), alpha);
    #include <colorspace_fragment>
  }
`;

function FlightPath({ site, still }: { site: LaunchSite; still: boolean }) {
  const geometry = useMemo(() => flightPath(site), [site]);
  const material = useMemo(() => new THREE.ShaderMaterial({
    vertexShader: pathVertex, fragmentShader: pathFragment, transparent: true, depthWrite: false,
    uniforms: { uTime: { value: 0 }, uGrown: { value: 1 } },
  }), []);
  const age = useRef(0);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);
  useEffect(() => { age.current = 0; }, [site]);
  useFrame((_, delta) => {
    age.current += Math.min(delta, 0.05);
    material.uniforms.uTime.value = still ? 0.6 : age.current;
    material.uniforms.uGrown.value = still ? 1 : Math.min(1, Math.max(0, age.current - 0.5) / 1.1);
  });
  return <mesh geometry={geometry} material={material} renderOrder={3} />;
}

function Marker({ site, focused, still }: { site: LaunchSite; focused: boolean; still: boolean }) {
  const pulse = useRef<THREE.Mesh>(null);
  const position = useMemo(() => siteOnGlobe(site.id).multiplyScalar(EARTH_RADIUS * 1.004), [site.id]);
  const turn = useMemo(() => new THREE.Quaternion().setFromUnitVectors(FORWARD, position.clone().normalize()), [position]);
  useFrame(({ clock }) => {
    if (!pulse.current) return;
    const k = still ? 0.35 : (clock.getElapsedTime() * 0.55) % 1;
    pulse.current.scale.setScalar(1 + k * 2.6);
    (pulse.current.material as THREE.MeshBasicMaterial).opacity = 0.7 * (1 - k);
  });
  return (
    <group position={position} quaternion={turn}>
      <mesh renderOrder={2}>
        <circleGeometry args={[focused ? 0.62 : 0.5, 24]} />
        <meshBasicMaterial color={focused ? '#ffd8a6' : '#f6eadb'} transparent opacity={focused ? 1 : 0.85} depthWrite={false} toneMapped={false} />
      </mesh>
      <mesh renderOrder={2}>
        <ringGeometry args={[1.05, 1.28, 40]} />
        <meshBasicMaterial color={focused ? '#ffd8a6' : '#f0e3d2'} transparent opacity={focused ? 0.95 : 0.5} depthWrite={false} toneMapped={false} />
      </mesh>
      {focused && (
        <mesh ref={pulse} renderOrder={2}>
          <ringGeometry args={[1.2, 1.32, 40]} />
          <meshBasicMaterial color="#ffd8a6" transparent opacity={0} depthWrite={false} toneMapped={false} />
        </mesh>
      )}
    </group>
  );
}

// The names on the globe: plain page elements that follow it. They have no React root of their
// own, so they can be taken away in the middle of a frame when the dive begins. The panel holds
// the same choices for keyboards and screen readers.
function SiteNames({ focus, onFocus }: { focus: LaunchSiteId; onFocus?: (id: LaunchSiteId) => void }) {
  const gl = useThree((state) => state.gl);
  const anchor = useRef<THREE.Group>(null);
  const buttons = useRef<HTMLButtonElement[]>([]);
  const report = useRef(onFocus);
  const spots = useMemo(() => LAUNCH_SITES.map((site) => siteOnGlobe(site.id).multiplyScalar(EARTH_RADIUS * 1.004)), []);
  const here = useMemo(() => new THREE.Vector3(), []);
  const centre = useMemo(() => new THREE.Vector3(), []);
  const view = useMemo(() => new THREE.Vector3(), []);
  useEffect(() => { report.current = onFocus; }, [onFocus]);
  useEffect(() => {
    const layer = document.createElement('div');
    layer.className = 'launch-markers';
    layer.setAttribute('aria-hidden', 'true');
    buttons.current = LAUNCH_SITES.map((site, index) => {
      const button = document.createElement('button');
      const number = document.createElement('i');
      button.type = 'button';
      button.tabIndex = -1;
      button.style.visibility = 'hidden';
      number.textContent = String(index + 1);
      button.append(number, site.shortName);
      button.addEventListener('click', () => report.current?.(site.id));
      layer.append(button);
      return button;
    });
    gl.domElement.parentElement?.append(layer);
    return () => { layer.remove(); buttons.current = []; };
  }, [gl]);
  useFrame(({ camera, size }) => {
    if (!anchor.current) return;
    anchor.current.getWorldPosition(centre);
    buttons.current.forEach((button, index) => {
      // Sites on the far side of the Earth are out of sight, and so are their names.
      here.copy(spots[index]).applyMatrix4(anchor.current!.matrixWorld);
      const facing = view.copy(here).sub(centre).normalize().dot(camera.position.clone().sub(here).normalize());
      const seen = THREE.MathUtils.smoothstep(facing, 0.04, 0.2);
      here.project(camera);
      button.className = 'globe-marker launch-marker' + (LAUNCH_SITES[index].id === focus ? ' is-focus' : '');
      button.style.left = `${((here.x + 1) / 2) * size.width}px`;
      button.style.top = `${((1 - here.y) / 2) * size.height}px`;
      button.style.opacity = String(seen);
      button.style.visibility = seen < 0.05 ? 'hidden' : 'visible';
    });
  });
  return <group ref={anchor} />;
}

function Equator() {
  const geometry = useMemo(() => {
    const points = Array.from({ length: 241 }, (_, i) => new THREE.Vector3(Math.cos((i / 240) * Math.PI * 2), 0, Math.sin((i / 240) * Math.PI * 2)).multiplyScalar(EARTH_RADIUS * 1.0035));
    return new THREE.BufferGeometry().setFromPoints(points);
  }, []);
  const material = useMemo(() => new THREE.LineBasicMaterial({ color: '#ffe3bd', transparent: true, opacity: 0.3, depthWrite: false }), []);
  const line = useMemo(() => new THREE.Line(geometry, material), [geometry, material]);
  useEffect(() => () => { geometry.dispose(); material.dispose(); }, [geometry, material]);
  return <primitive object={line} renderOrder={1} />;
}

export function LaunchGlobe({ focus, still, leaving, onFocus }: { focus: LaunchSiteId; still: boolean; leaving: boolean; onFocus?: (id: LaunchSiteId) => void }) {
  const site = LAUNCH_SITES.find((item) => item.id === focus) ?? LAUNCH_SITES[0];
  return (
    <>
      <Equator />
      <FlightPath site={site} still={still} />
      {LAUNCH_SITES.map((item) => <Marker key={item.id} site={item} focused={item.id === focus} still={still} />)}
      {!leaving && <SiteNames focus={focus} onFocus={onFocus} />}
    </>
  );
}
