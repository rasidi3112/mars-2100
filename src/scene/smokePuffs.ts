import * as THREE from 'three';
import { NOISE_GLSL } from './glsl';

// A sheet of eight billows for smoke and steam. Each is a ball of folded noise that is looked
// through once, on the graphics card, when the scene loads. The sheet keeps the way the surface
// faces (red, green), how open it lies (blue) and how solid it is (alpha), so every puff can be
// lit by the real sun and by the engines instead of being a flat grey picture.

export const PUFF_COLUMNS = 4;
export const PUFF_ROWS = 2;

const fragment = /* glsl */ `
  varying vec2 vUv;
  ${NOISE_GLSL}
  float lumps(vec3 p) {
    float sum = 0.0;
    float share = 0.54;
    for (int i = 0; i < 5; i++) {
      sum += share * abs(vnoise(p) * 2.0 - 1.0);
      p = p * 2.07 + vec3(11.3, 4.7, 8.1);
      share *= 0.5;
    }
    return sum;
  }
  float density(vec3 p, vec3 seed) {
    vec3 bent = p + (vec3(vnoise(p * 1.3 + seed.zxy), vnoise(p * 1.3 + seed.yzx), vnoise(p * 1.3 + seed)) - 0.5) * 0.55;
    return 0.50 - length(bent) + (lumps(p * 2.1 + seed) - 0.27) * 1.25;
  }
  void main() {
    vec2 grid = vUv * vec2(${PUFF_COLUMNS}.0, ${PUFF_ROWS}.0);
    vec2 id = floor(grid);
    vec2 xy = (fract(grid) - 0.5) * 2.06;
    vec3 seed = vec3(id.x * 17.3 + 3.1, id.y * 23.9 + 9.2, id.x * 5.7 + id.y * 11.3);
    float through = 1.0;
    vec3 surface = vec3(xy, 0.0);
    float found = 0.0;
    const int STEPS = 44;
    for (int i = 0; i < STEPS; i++) {
      vec3 p = vec3(xy, 1.0 - 2.0 * (float(i) + 0.5) / float(STEPS));
      float d = density(p, seed);
      if (d > 0.0) through *= exp(-d * 30.0 * 2.0 / float(STEPS));
      if (found < 0.5 && through < 0.55) { surface = p; found = 1.0; }
      if (through < 0.01) break;
    }
    float e = 0.035;
    vec3 slope = vec3(
      density(surface + vec3(e, 0.0, 0.0), seed) - density(surface - vec3(e, 0.0, 0.0), seed),
      density(surface + vec3(0.0, e, 0.0), seed) - density(surface - vec3(0.0, e, 0.0), seed),
      density(surface + vec3(0.0, 0.0, e), seed) - density(surface - vec3(0.0, 0.0, e), seed));
    vec3 n = normalize(-slope + vec3(0.0, 0.0, 1e-4));
    float open = 1.0 - 0.55 * clamp(density(surface + n * 0.10, seed) * 7.0 + 0.35, 0.0, 1.0) - 0.45 * clamp(density(surface + n * 0.28, seed) * 4.0 + 0.5, 0.0, 1.0);
    // Nothing may reach the edge of its square.
    float fade = 1.0 - smoothstep(0.80, 0.98, length(xy));
    gl_FragColor = vec4(n.xy * 0.5 + 0.5, open, (1.0 - through) * fade);
  }
`;

export function createPuffSheet(gl: THREE.WebGLRenderer, tile: number) {
  const target = new THREE.WebGLRenderTarget(tile * PUFF_COLUMNS, tile * PUFF_ROWS, {
    depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter,
  });
  const material = new THREE.ShaderMaterial({
    vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
    fragmentShader: fragment, depthTest: false, depthWrite: false, blending: THREE.NoBlending,
  });
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), material);
  quad.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(quad);
  const before = gl.getRenderTarget();
  gl.setRenderTarget(target);
  gl.render(scene, new THREE.Camera());
  gl.setRenderTarget(before);
  quad.geometry.dispose();
  material.dispose();
  return target;
}
