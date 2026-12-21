import * as THREE from 'three';
import { AIR_GLSL } from './atmosphere';
import { PEAK_CELLS } from './earthData';
import { PLAN_HALF } from './launchTextures';

// Everything around the launch pad that is not a model: ground, plants, mountains, sea, clouds
// and sky, at real scale (1 unit = 1 metre, a planet of Earth's radius). One shader follows each
// view ray and works out what it meets.
//
// The colours of the ground come from satellite pictures (see earthData.ts), nested from 12 m per
// pixel at the pad to 10 km per pixel at the horizon. A picture like that turns to mush when you
// stand on a tower and look down, so close up the shader builds what the picture means: where it
// shows forest the ray is stepped through a layer of tree crowns with real height, so near trees
// hide the ground behind them; roads, concrete and gravel are cut from a drawn plan with sharp
// edges; grass, soil and water get detail that fades out exactly as fast as pixels grow.
// Mountains are met by stepping the ray over the measured elevation of the region.
//
// Two passes keep this quick. Air and clouds are soft, so they are worked out first in a picture
// of half the size (createSkyPass). The ground is drawn at full size and only where no model hides
// it (createWorldMaterial), and takes the air and the clouds in front of it from that picture.
//
// MODELLED: the plants, the pad's surroundings and the clouds. OBSERVED: colours, coast, relief.

export const CLOUD_BASE = 1700;
export const CLOUD_TOP = 2700;

const worldVertex = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = position;
    vec4 world = modelMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * viewMatrix * world;
    gl_Position.z = gl_Position.w * 0.99999; // always at the back
  }
`;

const worldCommon = /* glsl */ `
  uniform float uAlt;       // camera height above the ground at the pad
  uniform vec2 uCam;        // camera over the map: metres along the flight, metres to its right
  uniform float uTime;
  uniform float uPixel;     // angle of one pixel
  uniform sampler2D uNear;
  uniform sampler2D uMid;
  uniform sampler2D uRegion;
  uniform sampler2D uGlobe;
  uniform sampler2D uWeather;
  uniform sampler2D uCover;
  uniform sampler2D uHeight;
  uniform sampler2D uPeaks;     // highest ground in and around each square of a coarse grid
  uniform sampler2D uNoise;
  uniform sampler2D uCanopy;
  uniform sampler2D uClouds;
  uniform sampler2D uPlan;
  uniform sampler2D uSkyMap;    // this site's sky as seen from the ground, all the way round
  uniform vec2 uPad;        // latitude and longitude, radians
  uniform vec2 uFlight;     // sine and cosine of the flight's bearing
  uniform vec2 uTurn;       // cosine and sine of the pad's turn against the flight
  uniform vec4 uSpans;      // half-widths of the near, middle and region maps and of the elevation
  uniform float uPadElevation;
  uniform float uRelief;    // highest ground above the pad, metres (0 = flat country)
  uniform float uSkyline;   // slope up to the highest ground seen from the pad
  uniform vec4 uPlants;     // tallest plants (m), width of the crown texture (m), lone trees on open ground, tint
  uniform vec3 uLawn;       // mown grass inside the fence
  uniform vec3 uSoil;
  uniform float uClearing;
  uniform vec3 uSunLight;   // sunlight on the ground
  uniform vec3 uSkyLight;   // light of the whole sky on flat ground
  uniform vec4 uFlash;      // engine light: strength, and where it is (x, height, z)
  uniform vec3 uCloudiness; // cover, haze veil, wind
  varying vec3 vDir;
  ${AIR_GLSL}

  const float PI = 3.14159265;
  const float CLOUD_LOW = ${CLOUD_BASE.toFixed(1)};
  const float CLOUD_HIGH = ${CLOUD_TOP.toFixed(1)};
  const float PLAN = ${PLAN_HALF.toFixed(1)};
  const float PEAK_CELLS = ${PEAK_CELLS.toFixed(1)};

  // ---------- places ----------

  // Flight frame (along, right) to east and north.
  vec2 compass(vec2 p) { return vec2(p.x * uFlight.x + p.y * uFlight.y, p.x * uFlight.y - p.y * uFlight.x); }
  // Flight frame to the pad's own axes.
  vec2 padAxes(vec2 p) { return vec2(p.x * uTurn.x - p.y * uTurn.y, p.x * uTurn.y + p.y * uTurn.x); }

  // Unit vector from the planet's centre to a point given relative to the camera, in the frame
  // (east, north, up) of the pad. shell is the point's height.
  vec3 fromCentre(vec3 rel, float shell) {
    float radius = uR + shell;
    vec3 n = vec3(rel.x, rel.y + uR + uAlt, rel.z + uCam.y) / radius;
    float alpha = uCam.x / uR;
    float ca = cos(alpha);
    float sa = sin(alpha);
    vec2 e = compass(vec2(n.x * ca + n.y * sa, n.z));
    return vec3(e, n.y * ca - n.x * sa);
  }

  // Longitude and latitude relative to the pad.
  vec2 lonLat(vec3 n) {
    float s0 = sin(uPad.x);
    float c0 = cos(uPad.x);
    return vec2(atan(n.x, n.z * c0 - n.y * s0), asin(clamp(n.z * s0 + n.y * c0, -1.0, 1.0)) - uPad.x);
  }

  float edgeFade(vec2 uv, float margin) {
    vec2 e = min(uv, 1.0 - uv);
    return smoothstep(0.0, margin, min(e.x, e.y));
  }

  vec4 noise(vec2 p, vec2 gx, vec2 gy, float metres) { return textureGrad(uNoise, p / metres, gx / metres, gy / metres); }

  // ---------- relief ----------

  // Ground above the pad's level. The pad and its surroundings are level; the land rises from there.
  float relief(vec2 p) {
    vec2 uv = 0.5 + 0.5 * compass(p) / uSpans.w;
    float e = textureLod(uHeight, uv, 0.0).r - uPadElevation;
    return max(e, 0.0) * smoothstep(900.0, 2700.0, length(p)) * edgeFade(uv, 0.06);
  }

  // Distance to the first mountain along the ray, or -1. edge is how much of the pixel it fills:
  // below 1 along a skyline, so that ridges are drawn without steps.
  float meetRelief(vec3 d, float h, float tg, out float edge) {
    edge = 1.0;
    if (uRelief < 1.0) return -1.0;
    if (tg < 0.0 && h < 900.0 && d.y > uSkyline) return -1.0;
    if (tg > 0.0 && tg < 850.0) return -1.0;
    float bend = (1.0 - d.y * d.y) / (2.0 * uR);
    float from = 850.0;
    float to = tg > 0.0 ? tg : 100000.0;
    if (h > uRelief) {
      if (d.y >= 0.0) return -1.0;
      from = max(from, (h - uRelief) / -d.y * 0.98);
    }
    // The elevation map has an edge: a camera far out over the sea starts where the ray can reach it.
    from = max(from, (length(uCam) - uSpans.w * 1.42) / max(length(d.xz), 0.01));
    if (from >= to) return -1.0;
    float t = from;
    float t1 = from;
    float t2 = from;
    float gap1 = 1e6;
    float gap2 = 1e6;
    // A sliver of ridge that was met or just missed; what lies behind it decides how it is drawn.
    float ridge = -1.0;
    float floorStep = (to - from) / float(RELIEF_STEPS);
    float cell = 1.9 * uSpans.w / PEAK_CELLS;
    for (int i = 0; i < RELIEF_STEPS * 2; i++) {
      float y = h + d.y * t + bend * t * t;
      float slope = d.y + 2.0 * bend * t;
      // One long step where nothing within reach is as high as the ray.
      float peak = textureLod(uPeaks, 0.5 + 0.5 * compass(uCam + d.xz * t) / uSpans.w, 0.0).r + 2.0;
      if (y > peak) {
        if (y > uRelief && slope > 0.0) return ridge;
        t2 = t;
        t1 = t;
        gap2 = 1e6;
        gap1 = 1e6;
        t += max(min(cell, (y - peak) / max(-slope, 1e-4)), t * 0.02);
        if (t > to) break;
        continue;
      }
      float g = relief(uCam + d.xz * t);
      float gap = g > 1.0 ? y - g : max(y, 1.0);
      float a = t1;
      float b = t;
      bool met = gap < 0.0;
      if (!met && gap1 < gap2 && gap1 <= gap && gap1 < (t - t2) * 0.16) {
        // Closer here than before and after: a ridge may stand between the steps.
        float l = t2;
        float r = t;
        float best = gap1;
        float at = t1;
        for (int j = 0; j < 6; j++) {
          float m = r - at > at - l ? mix(at, r, 0.42) : mix(at, l, 0.42);
          float over = h + d.y * m + bend * m * m - relief(uCam + d.xz * m);
          if (over < best) { if (m > at) l = at; else r = at; best = over; at = m; }
          else if (m > at) r = m; else l = m;
        }
        float share = clamp(0.5 - best / (at * uPixel), 0.0, 1.0);
        if (best < 0.0) {
          met = true;
          edge = share;
          a = t2;
          b = at;
        } else if (share > 0.0 && ridge < 0.0) {
          ridge = at;
          edge = share;
        }
      } else if (met) {
        // How far the ray goes in behind this point: a sliver near the skyline fills less of the pixel.
        float deep = -gap;
        for (int j = 1; j <= 3; j++) {
          float m = t + float(j * j) * 170.0;
          deep = max(deep, relief(uCam + d.xz * m) - (h + d.y * m + bend * m * m));
        }
        edge = clamp(0.5 + deep / (t * uPixel), 0.0, 1.0);
      }
      if (met) {
        // Another slope behind the sliver: no sky shows past it.
        if (ridge > 0.0) { edge = 1.0; return ridge; }
        for (int j = 0; j < 7; j++) {
          float m = 0.5 * (a + b);
          if (h + d.y * m + bend * m * m < relief(uCam + d.xz * m)) b = m; else a = m;
        }
        if (edge > 0.99) return b;
        ridge = b;
        t = max(t, b) + 1700.0;
        t1 = t;
        t2 = t;
        gap1 = 1e6;
        gap2 = 1e6;
        if (t > to) break;
        continue;
      }
      if (y > uRelief && slope > 0.0) return ridge;
      t2 = t1;
      gap2 = gap1;
      t1 = t;
      gap1 = gap;
      t += max(max(t * 0.038, 110.0), max(gap * 1.7, min(floorStep, t * 0.09)));
      if (t > to) break;
    }
    // Land or sea behind the sliver, not sky.
    if (tg > 0.0) edge = 1.0;
    return ridge;
  }

  // ---------- plants ----------

  // How thickly plants stand at p: 0 on roads and lawns, 1 in closed forest.
  float thicket(vec2 p) {
    vec2 uv = 0.5 + 0.5 * compass(p) / uSpans.x;
    vec3 c = textureLod(uCover, uv, 0.0).rgb;
    float ragged = textureLod(uNoise, p / 230.0, 0.0).g - 0.5;
    float share = c.r * 1.12 + uPlants.z * (0.6 + ragged) * (1.0 - c.b * 0.7) * (1.0 - smoothstep(0.02, 0.2, c.g));
    share *= smoothstep(uClearing - 6.0, uClearing + 60.0, length(p) + ragged * 74.0);
    vec2 q = padAxes(p);
    float corridor = q.y > 0.0 ? smoothstep(34.0, 52.0, abs(q.x + 12.0) + ragged * 8.0) : 1.0;
    return clamp(share * mix(1.0, corridor, 1.0 - smoothstep(2600.0, 3000.0, q.y)), 0.0, 1.0);
  }

  // The crown over p, in shares of the tallest plant. x: its top, y: its underside, z: number of
  // the tree. Two layers of different size hide that the pattern repeats.
  vec3 layerA(vec2 p, float share, float lod) {
    vec4 c = textureLod(uCanopy, p / uPlants.y, lod);
    return vec3(c.r * smoothstep(0.0, 0.07, share - c.g * 0.94), c.b, c.g);
  }
  vec3 layerB(vec2 p, float share, float lod) {
    vec2 a = p / uPlants.y;
    vec4 c = textureLod(uCanopy, vec2(a.y, -a.x) * 0.73 + 0.37, lod - 0.45);
    return vec3(c.r * smoothstep(0.0, 0.07, share - c.g * 0.94), c.b, c.g) * vec3(0.92, 0.92, 1.0);
  }
  float bushes(vec2 p, float share, float lod) {
    return textureLod(uCanopy, p / uPlants.y, lod).a * 0.15 * smoothstep(0.04, 0.5, share);
  }

  // Does height y at p lie inside leaves? Returns the crown that was met.
  bool insidePlant(vec2 p, float y, float share, float lod, out vec3 crown) {
    crown = layerA(p, share, lod);
    if (y < crown.x && y > crown.y) return true;
    crown = layerB(p, share, lod);
    if (y < crown.x && y > crown.y) return true;
    float b = bushes(p, share, lod);
    crown = vec3(b, 0.0, 0.5);
    return y < b;
  }

  float topAt(vec2 p, float share, float lod) {
    return max(max(layerA(p, share, lod).x, layerB(p, share, lod).x), bushes(p, share, lod));
  }

  // Leaves are greener than the map, which mixes them with the dark gaps between the crowns.
  vec3 leafColour(vec3 mean) { return mix(mean, dot(mean, vec3(0.3, 0.55, 0.15)) * vec3(0.78, 1.28, 0.42), 0.45); }

  // Forest seen from too far away to draw its trees. With the sun behind the camera the lit sides
  // of the crowns face it and the forest is bright; against the sun it shows its shaded sides.
  // The numbers are what the drawn trees come to on average.
  vec3 forestTone(vec3 d) { return vec3(1.40, 1.28, 1.08) + vec3(0.78, 0.74, 0.48) * clamp(-dot(d, uSun), -0.35, 1.0); }

  // Share of sunlight that gets past the plants between a point and the sun. y in shares.
  float plantShade(vec2 p, float y, float share, float top, float lod) {
    float light = 1.0;
    vec2 way = uSun.xz / max(uSun.y, 0.12) * top;
    float rise = max(1.0 - y, 0.05) / float(SHADE_STEPS);
    for (int i = 1; i <= SHADE_STEPS; i++) {
      float up = rise * (float(i) - 0.4);
      vec2 at = p + way * up;
      vec3 a = layerA(at, share, lod);
      vec3 b = layerB(at, share, lod);
      float level = y + up;
      float cover = smoothstep(-0.03, 0.08, a.x - level) * smoothstep(-0.1, 0.03, level - a.y);
      cover = max(cover, smoothstep(-0.03, 0.08, b.x - level) * smoothstep(-0.1, 0.03, level - b.y));
      light *= 1.0 - 0.82 * cover;
    }
    return light;
  }

  // ---------- clouds ----------

  // Which of two cloud patterns covers a place: 0 or 1, with a short blend. Two patterns of
  // different size and direction keep the deck from repeating when it is seen from above.
  float cloudKind(vec2 p) { return smoothstep(0.44, 0.58, textureLod(uClouds, p / 83000.0 + 0.23, 1.0).g); }

  float heaps(vec2 p, float lod, float kind) {
    vec2 q = p + uTime * vec2(uCloudiness.z, uCloudiness.z * 0.35);
    float a = kind < 0.99 ? textureLod(uClouds, q / 9700.0, lod).r : 0.0;
    float b = kind > 0.01 ? textureLod(uClouds, vec2(q.x * 0.797 - q.y * 0.604, q.x * 0.604 + q.y * 0.797) / 15100.0, max(lod - 0.64, 0.0)).r : 0.0;
    return mix(a, b, kind);
  }

  // How deep p is inside a cloud (negative outside). level is 0 at the base and 1 at the top, and
  // cover how much of the sky is meant to be cloudy here. A flat base, steep sides, then a round
  // top: the last part of the height is hard to reach, which keeps peaks from growing into spikes.
  float cloudDepth(vec2 p, float level, float lod, float cover, float kind) {
    // The outline wanders with height, so that the sides bulge instead of hanging like curtains.
    vec2 bulge = vec2(sin(level * 8.3 + p.y * 0.0093 + p.x * 0.0021), cos(level * 6.7 + p.x * 0.0107 - p.y * 0.0017)) * 62.0;
    float l2 = level * level;
    return heaps(p + bulge, lod, kind) - (0.985 - cover + level * 0.06 + l2 * 0.10 + l2 * l2 * level * 0.46 + (1.0 - smoothstep(0.0, 0.10, level)) * 0.05);
  }

  float coverAt(vec2 p, float weather) {
    float streets = textureLod(uClouds, vec2(p.x * 0.6 + p.y * 0.8, p.y * 0.6 - p.x * 0.8) * vec2(1.0, 0.45) / 38000.0 + 0.31, 1.0).g - 0.5;
    float fields = textureLod(uClouds, p / 171000.0 + 0.7, 0.0).g - 0.5;
    float high = smoothstep(6000.0, 45000.0, uAlt);
    // From high up the gaps between clouds close; a thinner deck keeps the coast in sight.
    return mix(uCloudiness.x, min(uCloudiness.x, 0.40) - 0.075, smoothstep(3500.0, 16000.0, uAlt)) + streets * mix(0.34, 0.5, high) + fields * 0.62 * max(high, smoothstep(20000.0, 90000.0, length(p))) + weather;
  }

  float weatherAt(vec3 n, float away) {
    vec2 ll = lonLat(n);
    vec2 uv = vec2((ll.x + uPad.y) / (2.0 * PI) + 0.5, (ll.y + uPad.x) / PI + 0.5);
    float day = textureLod(uWeather, uv, clamp(log2(max(away, 1.0) * uPixel / 6000.0) + 2.0, 0.0, 5.0)).r;
    // Launch weather at the pad: the sky right over it is clear. Far away, the clouds of a real day.
    float calm = smoothstep(2500.0, 14000.0, away);
    return mix(-0.6, 0.0, calm) + (smoothstep(0.05, 0.62, day) - 0.36) * 0.8 * smoothstep(40000.0, 200000.0, away);
  }

  // Shade thrown by the cloud deck on the ground. Far away, single shadows are finer than a pixel
  // and only their average is left.
  float cloudShade(vec2 p, float away) {
    float single = 1.0 - smoothstep(60000.0, 260000.0, away);
    if (single <= 0.0) return 0.86;
    vec2 at = p + uSun.xz / max(uSun.y, 0.15) * 1900.0;
    float calm = mix(-0.6, 0.0, smoothstep(2500.0, 14000.0, length(at)));
    float lod = clamp(log2(max(away * uPixel, 1.0) * 512.0 / 9700.0) + 1.2, 2.5, 7.0);
    float shade = 1.0 - 0.62 * smoothstep(-0.02, 0.09, cloudDepth(at, 0.25, lod, coverAt(at, calm), cloudKind(at))) * smoothstep(0.02, 0.2, uSun.y);
    return mix(0.86, shade, single);
  }

  // ---------- light ----------

  // The sky in one direction, for reflections.
  vec3 skyAt(vec3 d) { return textureLod(uSkyMap, vec2(atan(d.z, d.x) / (2.0 * PI) + 0.5, asin(clamp(d.y, -1.0, 1.0)) / PI + 0.5), 0.0).rgb; }

  // ---------- ground ----------

  struct Ground { vec3 colour; float water; float plain; };

  // Colour of the ground from the nested maps, and how much of it is water. A map is only read
  // where no finer one covers it.
  Ground mapAt(vec3 n, vec2 p, vec2 gx, vec2 gy, float t) {
    vec2 ex = compass(gx);
    vec2 ey = compass(gy);
    vec2 uvN = 0.5 + 0.5 * compass(p) / uSpans.x;
    float wN = t < 60000.0 ? edgeFade(uvN, 0.08) : 0.0;
    vec3 col = vec3(0.0);
    float water = 0.0;
    if (wN < 1.0) {
      vec2 ll = lonLat(n);
      vec2 metres = vec2(ll.x * cos(uPad.x), ll.y) * uR;
      vec2 uvM = 0.5 + 0.5 * metres / uSpans.y;
      float wM = edgeFade(uvM, 0.06);
      if (wM < 1.0) {
        vec2 uvR = 0.5 + 0.5 * metres / uSpans.z;
        float wR = edgeFade(uvR, 0.1);
        if (wR < 1.0) {
          vec2 uvG = vec2((ll.x + uPad.y) / (2.0 * PI) + 0.5, (ll.y + uPad.x) / PI + 0.5);
          col = textureLod(uGlobe, uvG, clamp(log2(t * uPixel / 6000.0) + 1.5, 0.0, 5.0)).rgb * 0.95;
          water = smoothstep(0.004, 0.03, col.b - max(col.r, col.g * 0.9)) * (1.0 - smoothstep(0.12, 0.3, col.g));
        }
        if (wR > 0.0) {
          vec3 c = textureGrad(uRegion, uvR, ex * 0.5 / uSpans.z, ey * 0.5 / uSpans.z).rgb;
          col = mix(col, c, wR);
          water = mix(water, smoothstep(0.008, 0.03, c.b - c.r) * (1.0 - smoothstep(0.1, 0.22, c.g)), wR);
        }
      }
      if (wM > 0.0) {
        vec3 c = textureGrad(uMid, uvM, ex * 0.5 / uSpans.y, ey * 0.5 / uSpans.y).rgb;
        col = mix(col, c, wM);
        water = mix(water, smoothstep(0.006, 0.026, c.b - c.r) * (1.0 - smoothstep(0.2, 0.36, c.g)), wM);
      }
    }
    if (wN > 0.0) {
      // Nudging the lookup by half a map pixel breaks its soft squares into ragged, natural edges.
      vec2 nudge = (noise(p, gx, gy, 57.0).rg - 0.5) * 17.0 + (noise(p, gx, gy, 13.0).rg - 0.5) * 7.0;
      vec2 uvX = uvN + 0.5 * compass(nudge) / uSpans.x;
      vec3 c = textureGrad(uNear, uvX, ex * 0.5 / uSpans.x, ey * 0.5 / uSpans.x).rgb;
      col = mix(col, c, wN);
      water = mix(water, smoothstep(0.35, 0.65, textureLod(uCover, uvX, 0.0).g), wN);
    }
    return Ground(col, water, wN);
  }

  // Fields, soil and grass: detail for open ground, made of noise at every size from hedgerows
  // down to tufts. Each size melts into its own average as soon as a pixel covers it.
  vec3 openGround(vec3 col, vec2 p, vec2 gx, vec2 gy) {
    vec4 a = noise(p, gx, gy, 340.0);
    vec4 b = noise(p.yx, gx.yx, gy.yx, 74.0);
    vec4 c = noise(p, gx, gy, 16.0);
    vec4 e = noise(p.yx, gx.yx, gy.yx, 3.4);
    float green = smoothstep(0.0, 0.05, col.g - col.r * 1.02);
    float dry = smoothstep(0.42, 0.72, a.g * 0.45 + b.r * 0.55);
    vec3 soil = mix(col, uSoil * (0.55 + dot(col, vec3(0.6))), 0.6);
    col = mix(col * vec3(0.92, 1.05, 0.9), soil, dry * mix(0.75, 0.35, green));
    float tufts = (b.a - 0.5) * 0.35 + (c.g - 0.5) * 0.6 + (c.a - 0.5) * 0.45 + (e.a - 0.5) * 0.55;
    return max(col * (1.0 + tufts), 0.004);
  }

  // Inside the fence: mown grass, roads, concrete and the crawlerway, cut from the drawn plan.
  vec3 siteGround(vec3 col, vec2 p, vec2 gx, vec2 gy, float size, out float shade, out float hard) {
    vec2 q = padAxes(p);
    float r = length(p);
    shade = 1.0;
    hard = 0.0;
    float ragged = noise(p, gx, gy, 230.0).g - 0.5;
    float mown = 1.0 - smoothstep(uClearing - 26.0, uClearing + 34.0, r + ragged * 60.0);
    float corridor = q.y > 0.0 ? (1.0 - smoothstep(30.0, 50.0, abs(q.x + 12.0) + ragged * 10.0)) * (1.0 - smoothstep(2500.0, 3000.0, q.y)) : 0.0;
    float lawn = max(mown, corridor * 0.85);
    if (lawn > 0.0) {
      vec4 b = noise(p, gx, gy, 88.0);
      vec4 c = noise(p.yx, gx.yx, gy.yx, 21.0);
      vec4 e = noise(p, gx, gy, 4.2);
      float worn = smoothstep(0.5, 0.78, b.r * 0.6 + c.g * 0.4);
      vec3 grass = uLawn * (0.82 + 0.5 * b.g) * (1.0 + (c.a - 0.5) * 0.5 + (e.a - 0.5) * 0.7);
      grass = mix(grass, uSoil * (0.8 + 0.5 * e.g), worn * 0.62);
      col = mix(col, grass, lawn);
    }
    if (max(abs(q.x), abs(q.y)) < PLAN) {
      vec2 qx = padAxes(gx);
      vec2 qy = padAxes(gy);
      vec4 plan = textureGrad(uPlan, 0.5 + q / (2.0 * PLAN), qx / (2.0 * PLAN), qy / (2.0 * PLAN));
      float w = clamp(size / 7.0, 0.025, 0.5);
      vec3 cut = smoothstep(vec3(0.5 - w), vec3(0.5 + w), plan.rgb);
      hard = max(max(cut.r, cut.g), cut.b);
      shade = 1.0 - 0.72 * smoothstep(0.22, 0.6, plan.a);
      if (hard < 0.004) return col;
      vec4 g = noise(q, qx, qy, 5.3);
      vec4 s = noise(q.yx, qx.yx, qy.yx, 47.0);
      vec4 f = noise(q, qx, qy, 1.3);
      // River stone, rutted by the crawler.
      vec3 stone = vec3(0.35, 0.305, 0.235) * (0.86 + 0.3 * s.g) * (1.0 + (g.a - 0.5) * 0.7 + (f.a - 0.5) * 0.8);
      col = mix(col, stone, cut.b);
      // Concrete slabs, stained, with joints every 7.5 m.
      vec2 slab = abs(fract(q / 7.5) - 0.5) * 7.5;
      float joint = (1.0 - smoothstep(0.03, 0.09 + size, 3.75 - max(slab.x, slab.y))) * clamp(0.12 / (size + 0.1), 0.0, 0.7);
      vec3 slabs = vec3(0.40, 0.385, 0.35) * (0.78 + 0.42 * s.r) * (1.0 + (g.g - 0.5) * 0.28 + (f.a - 0.5) * 0.16) * (1.0 - joint * 0.55);
      slabs *= 1.0 - 0.3 * smoothstep(0.62, 0.9, s.b);
      col = mix(col, slabs, cut.g);
      // Asphalt, worn paler where tyres run.
      vec3 tar = vec3(0.105, 0.102, 0.098) * (0.8 + 0.45 * s.g) * (1.0 + (f.a - 0.5) * 0.5);
      col = mix(col, tar, cut.r);
    }
    return col;
  }

  vec3 waterLight(vec3 bed, vec3 d, vec3 up, vec2 p, vec2 gx, vec2 gy, float t, float h, float sunShare) {
    // Waves of four sizes. Seen from far away they are smaller than a pixel: the surface then
    // only looks rougher, which widens the glitter of the sun. Broad patches of wind keep the
    // sea from looking the same everywhere.
    vec2 w1 = vec2(uTime * 2.2, uTime * 0.9);
    vec2 w2 = vec2(-uTime * 1.1, uTime * 1.6);
    vec2 pr = vec2(p.x * 0.8 - p.y * 0.6, p.x * 0.6 + p.y * 0.8);
    vec2 gxr = vec2(gx.x * 0.8 - gx.y * 0.6, gx.x * 0.6 + gx.y * 0.8);
    vec2 gyr = vec2(gy.x * 0.8 - gy.y * 0.6, gy.x * 0.6 + gy.y * 0.8);
    float size = length(gx) + length(gy);
    float wind = mix(noise(p, gx, gy, 5300.0).r * 0.6 + noise(pr, gxr, gyr, 1900.0).g * 0.4, 0.5, smoothstep(150.0, 1200.0, size));
    // The swell is bent and squeezed from place to place, so that it never repeats in rows.
    vec2 bent = (noise(p, gx, gy, 1370.0).rg - 0.5) * 420.0 + (noise(pr, gxr, gyr, 410.0).gb - 0.5) * 95.0;
    vec4 a = noise(pr + bent + w1 * 3.0, gxr, gyr, 370.0);
    vec4 b = noise(p.yx + bent * 0.7 + w2 * 2.0, gx.yx, gy.yx, 97.0);
    vec4 c = noise(pr.yx + w1, gxr.yx, gyr.yx, 23.0);
    // A layer is used only while its tile spans many pixels; closer together, its repeats would
    // line up into a grid.
    vec3 seen = 1.0 - smoothstep(vec3(5.0, 1.3, 0.3), vec3(22.0, 5.0, 1.4), vec3(size));
    vec2 slope = ((a.rg - 0.5) * 0.034 * seen.x + (b.gr - 0.5) * 0.055 * seen.y + (c.rg - 0.5) * 0.10 * seen.z) * (0.4 + 1.1 * wind);
    float rough = mix(0.0016, 0.012, smoothstep(2.0, 60.0, size)) + 0.02 * smoothstep(3000.0, 200000.0, t);
    vec3 n = normalize(up + vec3(slope.x, 0.0, slope.y) * (1.0 - smoothstep(20.0, 400.0, size) * 0.8));
    float facing = max(dot(n, -d), 0.02);
    float mirror = 0.02 + 0.98 * pow(1.0 - facing, 5.0) * mix(1.0, 0.62, smoothstep(0.002, 0.03, rough));
    vec3 r = reflect(d, n);
    r.y = abs(r.y) + 0.012;
    vec3 sky = skyAt(normalize(r));
    vec3 half2 = normalize(uSun - d);
    float nh = max(dot(n, half2), 0.0);
    float a2 = rough;
    float spread = nh * nh * (a2 - 1.0) + 1.0;
    float glitter = min(a2 / (PI * spread * spread), 900.0) * (0.02 + 0.98 * pow(1.0 - max(dot(half2, -d), 0.0), 5.0)) / (4.0 * max(facing * max(dot(up, uSun), 0.05), 0.04)) * max(dot(up, uSun), 0.0);
    float foam = smoothstep(0.80, 0.93, c.b * 0.55 + b.b * 0.45) * 0.16 * (1.0 - smoothstep(1.0, 14.0, size));
    vec3 body = (bed / PI) * (uSunLight * max(dot(up, uSun), 0.0) * sunShare + uSkyLight);
    return mix(body + foam * uSkyLight * 0.4, sky, mirror) + uSunLight * min(glitter, 60.0) * sunShare;
  }

  // Light from the ground at distance t toward the camera.
  vec3 groundLight(vec3 d, vec3 ddx, vec3 ddy, float tg, float h, bool hill) {
    float t = tg;
    vec3 up = normalize(vec3(d.x * t, d.y * t + uR + h, d.z * t));
    vec2 p = uCam + d.xz * t;
    vec3 n = up;
    if (hill) {
      float e = max(110.0, t * uPixel * 1.5);
      float gX = relief(p + vec2(e, 0.0)) - relief(p - vec2(e, 0.0));
      float gZ = relief(p + vec2(0.0, e)) - relief(p - vec2(0.0, e));
      n = normalize(vec3(-gX, 2.0 * e, -gZ));
    }
    float facing = min(dot(d, n), -0.012);
    vec2 gx = t * (ddx.xz - d.xz * dot(ddx, n) / facing);
    vec2 gy = t * (ddy.xz - d.xz * dot(ddy, n) / facing);
    float size = t * uPixel;
    float away = length(p);
    float sunShare = cloudShade(p, t);
    vec3 centre = fromCentre(d * t, 0.0);
    Ground g = mapAt(centre, p, gx, gy, t);
    vec3 colour = g.colour * 0.78;

    vec3 plants = vec3(0.0);
    float planted = 0.0;
    // Step through the plants, if this place has any and they are big enough to see.
    float fadeOut = 1.0 - smoothstep(2600.0, 5200.0, t);
    float top = uPlants.x * fadeOut;
    // How fast the ray sinks toward the ground here; slopes facing the camera are met sooner.
    float sink = max(-dot(d, n), 0.004);
    if (g.plain > 0.0 && g.water < 0.6 && top > 0.3 && h > top + 1.0) {
      float start = max(t - top / sink, t * 0.5);
      float deep = (t - start) * sink / top;
      float lod = clamp(log2(max(size * 1.2, 0.001) * 512.0 / uPlants.y), 0.0, 7.0);
      float lastT = start;
      vec3 crown = vec3(0.0);
      float found = -1.0;
      float shake = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * smoothstep(500.0, 1400.0, t);
      vec3 shares = vec3(thicket(uCam + d.xz * start), thicket(uCam + d.xz * mix(start, t, 0.5)), thicket(p));
      float steps = max(shares.x, max(shares.y, shares.z)) < 0.004 ? 0.0 : clamp((t - start) * length(d.xz) / (uPlants.y * 0.017), 7.0, float(PLANT_STEPS));
      for (int i = 1; i <= PLANT_STEPS; i++) {
        if (float(i) > steps + 0.5) break;
        // Neighbouring pixels start a little earlier or later, so far trees never line up in rows.
        float s = i >= int(steps) ? 1.0 : (float(i) - shake) / steps;
        float at = mix(start, t, s);
        vec2 q = uCam + d.xz * at;
        float share = s < 0.5 ? mix(shares.x, shares.y, s * 2.0) : mix(shares.y, shares.z, s * 2.0 - 1.0);
        if (share > 0.004 && insidePlant(q, (1.0 - s) * deep, share, lod, crown)) { found = at; break; }
        lastT = at;
      }
      if (found > 0.0) {
        float a = lastT;
        float b = found;
        for (int j = 0; j < 4; j++) {
          float m = 0.5 * (a + b);
          vec2 q = uCam + d.xz * m;
          vec3 c;
          if (insidePlant(q, (t - m) * sink / top, thicket(q), lod, c)) { b = m; crown = c; } else a = m;
        }
        float y = (t - b) * sink / top;
        t = b;
        p = uCam + d.xz * t;
        float share = thicket(p);
        float e = max(0.5, size * 1.2);
        float hx = topAt(p + vec2(e, 0.0), share, lod) - topAt(p - vec2(e, 0.0), share, lod);
        float hz = topAt(p + vec2(0.0, e), share, lod) - topAt(p - vec2(0.0, e), share, lod);
        vec3 leafN = normalize(vec3(-hx * top, 2.0 * e * 0.8, -hz * top) + vec3(-d.x, 0.0, -d.z) * 0.6 * e);
        vec4 grain = textureLod(uNoise, p / 9.0 + y * 0.7, clamp(lod + 1.2, 0.0, 6.0));
        // Leaves: the map's own colour, lifted because the picture averages lit crowns and dark gaps.
        vec3 mean = textureLod(uNear, 0.5 + 0.5 * compass(p) / uSpans.x, 1.0).rgb * 0.78;
        vec3 leaf = leafColour(mean) * (1.55 - 0.32 * smoothstep(0.2, 0.95, -dot(d, uSun)));
        float kin = fract(crown.z * 7.3);
        leaf *= mix(vec3(0.66, 0.78, 0.66), vec3(1.5, 1.26, 0.98), kin) * (0.62 + 0.76 * grain.a);
        leaf = clamp(leaf, vec3(0.008, 0.014, 0.005), vec3(0.17, 0.2, 0.1));
        // Lower and deeper in the crown it gets darker.
        float depth = clamp((y - crown.y) / max(crown.x - crown.y, 0.05), 0.0, 1.0);
        float open = mix(0.28, 1.0, depth * (0.45 + 0.55 * y));
        float lit = max(dot(leafN, uSun), 0.0) * 0.82 + 0.18 * max(uSun.y, 0.0);
        float shade = SHADE_STEPS > 0 ? plantShade(p, min(y + 0.07, 0.99), share, top, lod) : mix(0.5, 1.0, depth);
        // Sun shining through thin leaves toward the camera.
        float through = pow(max(dot(d, uSun), 0.0), 3.0) * 0.5;
        vec3 light = uSunLight * (lit * mix(0.55, 1.0, depth) + through * 0.4) * shade * sunShare + uSkyLight * open * (0.6 + 0.4 * leafN.y);
        light += uFlash.x * vec3(1.0, 0.66, 0.34) / (1.0 + dot(p - uFlash.yw, p - uFlash.yw) * 0.00004);
        plants = leaf / PI * light;
        // Farther out the drawn trees give way to the map without a border.
        planted = 1.0 - smoothstep(2700.0, 4900.0, t);
        if (planted >= 1.0) return plants;
      }
    }

    float shade = 1.0;
    float hard = 0.0;
    if (hill) {
      vec4 a = noise(p, gx, gy, 640.0);
      vec4 b = noise(p.yx, gx.yx, gy.yx, 150.0);
      colour *= 0.72 + 0.34 * a.r + 0.26 * b.b;
      float woods = smoothstep(0.0, 0.03, colour.g - colour.r);
      colour = mix(colour, leafColour(colour) * mix(vec3(1.0), forestTone(d), 0.6) * (0.82 + 0.4 * noise(p, gx, gy, 46.0).b), woods);
    } else if (g.water < 0.98 && t < 60000.0) {
      vec3 land = openGround(colour, p, gx, gy);
      float woods = smoothstep(2400.0, 4200.0, t) * (g.plain > 0.0 ? mix(smoothstep(0.0, 0.03, colour.g - colour.r), thicket(p), g.plain) : smoothstep(0.0, 0.03, colour.g - colour.r));
      if (woods > 0.0) land = mix(land, leafColour(colour) * forestTone(d) * (0.8 + 0.4 * noise(p, gx, gy, 210.0).b), woods);
      if (away < 3400.0) land = siteGround(land, p, gx, gy, size, shade, hard);
      colour = mix(land, colour, g.water);
      // Shadows of the plants on open ground.
      if (SHADE_STEPS > 0 && top > 0.3 && t < 3000.0 && g.water < 0.5) shade *= mix(plantShade(p, 0.0, thicket(p + uSun.xz / max(uSun.y, 0.12) * top * 0.4), top, clamp(log2(max(size * 1.2, 0.001) * 512.0 / uPlants.y), 0.0, 7.0)), 1.0, smoothstep(1800.0, 3000.0, t) * 0.6);
    }
    float flat2 = max(dot(n, uSun), 0.0);
    vec3 light = uSunLight * flat2 * shade * sunShare + uSkyLight * (0.55 + 0.45 * n.y);
    vec2 toFlash = p - uFlash.yw;
    light += uFlash.x * vec3(1.0, 0.66, 0.34) * uFlash.z / (uFlash.z + 40.0) / (1.0 + dot(toFlash, toFlash) * 0.00004);
    vec3 col = colour / PI * light;
    if (g.water > 0.01 && !hill && hard < 0.5) col = mix(col, waterLight(g.colour * 0.62, d, up, p, gx, gy, t, h, sunShare), g.water * (1.0 - hard));
    return mix(col, plants, planted);
  }

  // Height inside the cloud slab, 0 at its base and 1 at its top, at distance t along the ray.
  float cloudLevel(vec3 d, float h, float t) {
    return clamp((h + d.y * t + t * t * (1.0 - d.y * d.y) / (2.0 * uR) - CLOUD_LOW) / (CLOUD_HIGH - CLOUD_LOW), 0.0, 1.0);
  }

  // Colour of a cloud met at distance t; depth says how deep the ray goes into it, and comes back
  // with the fine shapes of its edge added.
  vec3 cloudLight(vec3 d, float h, float t, float lod, float cover, float kind, inout float depth) {
    vec2 q = uCam + d.xz * t;
    float level = cloudLevel(d, h, t);
    float seen = max(t * uPixel, 1.0) * mix(1.0 / max(abs(d.y), 0.06), 1.0, smoothstep(0.0, 0.3, level));
    vec2 drift = q + uTime * vec2(uCloudiness.z, uCloudiness.z * 0.35);
    vec2 qc = drift / 9700.0;
    float curlLod = max(log2(seen * 512.0 / 9700.0), 0.0);
    float fine = 1.0 - smoothstep(1.5, 4.5, curlLod);
    // Billows seen on the base and the top come from a picture lying flat, those on the sides from
    // one standing upright. A single picture would be drawn out into streaks on one of them.
    vec2 qs = vec2(drift.x * 0.77 - drift.y * 0.64, level * 1000.0 + (drift.x * 0.64 + drift.y * 0.77) * 0.25) / 9700.0;
    float sides = smoothstep(0.02, 0.22, level) * (1.0 - 0.7 * smoothstep(0.72, 1.0, level));
    float curl = textureLod(uClouds, mix(qc, qs, step(0.5, sides)), curlLod).b - 0.5;
    if (sides > 0.02 && sides < 0.98) curl = mix(textureLod(uClouds, qc, curlLod).b, textureLod(uClouds, qs, curlLod).b, sides) - 0.5;
    if (fine > 0.0) curl = curl * 0.66 + 0.5 * (mix(textureLod(uClouds, qc.yx * 2.7 + 0.31, curlLod + 1.43).b, textureLod(uClouds, qs.yx * 2.7 + 0.31, curlLod + 1.43).b, sides) - 0.5) * fine;
    float high = smoothstep(CLOUD_HIGH, 14000.0, h);
    depth += curl * mix(0.17, 0.26, high) * (1.0 - smoothstep(3.0, 6.0, curlLod));
    float e = 120.0 + seen * 2.0;
    vec2 slope = vec2(heaps(q + vec2(e, 0.0), lod, kind) - heaps(q - vec2(e, 0.0), lod, kind), heaps(q + vec2(0.0, e), lod, kind) - heaps(q - vec2(0.0, e), lod, kind)) * (85.0 / e);
    float ec = 26.0 + seen;
    float flat2 = textureLod(uClouds, qc, curlLod).b;
    slope += (vec2(textureLod(uClouds, qc + vec2(ec / 9700.0, 0.0), curlLod).b, textureLod(uClouds, qc + vec2(0.0, ec / 9700.0), curlLod).b) - flat2) * 0.16 * (1.0 - 0.7 * sides) + vec2(curl) * 0.10 * sides;
    // Sides lean outward, the top faces up, the base faces down.
    vec3 n = normalize(vec3(-slope.x * 8.0, mix(-0.5, 1.0, smoothstep(0.0, 0.6, level)), -slope.y * 8.0));
    float shadow = smoothstep(-0.05, 0.13, cloudDepth(q + uSun.xz / max(uSun.y, 0.25) * 280.0, min(level + 0.26, 1.0), lod + 0.8, cover, kind));
    float facing = dot(n, uSun) * 0.5 + 0.5;
    float thin = 1.0 - smoothstep(0.0, 0.10, depth);
    float forward = pow(max(dot(d, uSun), 0.0), 6.0);
    // Light wanders through a cloud many times, so even its shaded side stays pale.
    float lit = mix(0.30, 0.16, high) + 0.70 * facing * (1.0 - mix(0.72, 0.85, high) * shadow) + curl * mix(0.35, 0.6, high);
    lit *= mix(0.72, 1.0, smoothstep(0.0, 0.5, level)) * (1.0 + thin * (0.12 + 1.3 * forward));
    return uSunTop * sunThroughAir(2200.0, uSun.y) * max(lit, 0.12) * mix(0.245, 0.185, high) + uSkyLight * (0.11 + 0.10 * level);
  }
`;

// ---------- first pass: air and clouds ----------

const skyFragment = /* glsl */ `
  layout(location = 0) out vec4 outClouds; // light of the clouds, and how much they cover
  layout(location = 1) out vec4 outGlow;   // light of the air, and how far away the clouds are
  layout(location = 2) out vec4 outClear;  // share of the light from behind that gets through
  ${worldCommon}
  void main() {
    vec3 d = normalize(vDir);
    float h = max(uAlt, 1.5);
    float b = (h + uR) * d.y;
    float c = h * (2.0 * uR + h);
    float disc = b * b - c;
    float end = -1.0;
    if (disc > 0.0 && b < 0.0) end = c / (-b + sqrt(disc));

    vec3 glow = vec3(0.0);
    vec3 clear = vec3(1.0);
    vec2 span = insideAir(d, h);
    if (end > 0.0) airlight(d, h, h > AIR_TOP ? span.x : 0.0, end, AIR_STEPS, glow, clear);
    else if (span.y > span.x) airlight(d, h, span.x, span.y, AIR_STEPS, glow, clear);
    vec4 layer = vec4(0.0);
    float away = 0.0;

    // The cloud deck: a slab that curves with the ground, looked through in a few slices.
    float low = h < CLOUD_LOW ? 1.0 : 0.0;
    float shellIn = h < CLOUD_LOW ? CLOUD_LOW : (h > CLOUD_HIGH ? CLOUD_HIGH : h);
    float shellOut = h < CLOUD_LOW ? CLOUD_HIGH : (h > CLOUD_HIGH ? CLOUD_LOW : (d.y > 0.0 ? CLOUD_HIGH : CLOUD_LOW));
    float t0 = 0.0;
    float t1 = -1.0;
    {
      float yi = h - shellIn;
      float ri = uR + shellIn;
      float bi = (yi + ri) * d.y;
      float di = bi * bi - yi * (2.0 * ri + yi);
      if (yi > 0.0) t0 = (di > 0.0 && bi < 0.0) ? yi * (2.0 * ri + yi) / (-bi + sqrt(di)) : -1.0;
      else if (yi < 0.0) t0 = -bi + sqrt(max(di, 0.0));
      float yo = h - shellOut;
      float ro = uR + shellOut;
      float bo = (yo + ro) * d.y;
      float dz = bo * bo - yo * (2.0 * ro + yo);
      if (yo > 0.0) t1 = (dz > 0.0 && bo < 0.0) ? yo * (2.0 * ro + yo) / (-bo + sqrt(dz)) : t0 + 40000.0;
      else t1 = -bo + sqrt(max(dz, 0.0));
    }
    if (t0 >= 0.0 && t1 > t0 && (end < 0.0 || t0 < end)) {
      t1 = min(t1, t0 + 26000.0);
      if (end > 0.0) t1 = min(t1, end);
      vec3 centre = fromCentre(d * t0, shellIn);
      float weather = weatherAt(centre, length(uCam + d.xz * t0));
      vec2 middle = uCam + d.xz * mix(t0, t1, 0.4);
      float cover = coverAt(middle, weather);
      float kind = cloudKind(middle);
      // Puffs smaller than a few pixels melt into a thin, even veil.
      float melt = smoothstep(2.6, 5.4, log2(max(t0 * uPixel, 1.0) * 512.0 / 9700.0) + 1.4 * smoothstep(0.35, 0.05, abs(d.y)));
      float over = h > CLOUD_HIGH ? smoothstep(3000.0, 14000.0, h) : 0.0;
      // The heaps give the large shapes only. Their fine shapes come from cloudLight, where they
      // change with height; drawn out from base to top they would look like feathers.
      float lod = clamp(log2(max(t0 * uPixel, 1.0) * 512.0 / 9700.0) + 0.6, 3.4, 9.0);
      // Walk through the slab. Each time the ray has passed the deepest point of a cloud, that
      // cloud is laid over the ones behind it. The depth at that point is worked out from three
      // steps (a parabola), so it changes smoothly from pixel to pixel and edges come out clean.
      // Seen from below, the steps keep their place in the world, each a fixed share longer than
      // the last. Every row of pixels then looks at the same clouds in the same places; steps
      // that slide from row to row would fray the edges into a comb.
      const float slices = float(CLOUD_STEPS - 1);
      float grown = 0.4626 / (slices - 1.0);
      float first = floor(log(max(t0, 1.0)) / grown);
      float stride = (t1 - t0) / slices;
      float v0 = -1.0;
      float v1 = -1.0;
      float entry = t0;
      float last = t0;
      float see = 1.0;
      vec3 sum = vec3(0.0);
      float mean = 0.0;
      for (int i = 0; i <= CLOUD_STEPS; i++) {
        float t = t0 + stride * float(i);
        bool closing = i == CLOUD_STEPS;
        if (low > 0.5) {
          t = exp((first + float(i)) * grown);
          stride = t * grown;
          closing = closing || t > t1 + stride;
          t = clamp(t, t0, t1);
        }
        float v = closing ? -1.0 : cloudDepth(uCam + d.xz * t, cloudLevel(d, h, t), lod, cover, kind);
        if (v > 0.0 && v1 <= 0.0) entry = v1 < -0.9 ? t : mix(t, last, v / (v - v1));
        if (v1 >= v0 && v1 > v && v1 > -0.06 - 0.09 * melt) {
          float bend = v0 - 2.0 * v1 + v;
          float shift = v0 > -0.9 && v > -0.9 && bend < -1e-5 ? clamp(0.5 * (v0 - v) / bend, -0.5, 0.5) : 0.0;
          float depth = v1 - 0.25 * (v0 - v) * shift;
          float at = clamp(last + stride * shift, t0, t1);
          if (depth > 0.0) at = mix(at, entry, smoothstep(0.0, 0.05, depth));
          vec3 cloud = cloudLight(d, h, at, lod, cover, kind, depth);
          float solid = smoothstep(-0.012 - 0.09 * melt, mix(0.05, 0.17, over) + 0.09 * melt, depth) * mix(1.0, 0.82, melt);
          sum += see * solid * cloud;
          mean += see * solid * at;
          see *= 1.0 - solid;
          if (see < 0.04) break;
        }
        if (closing) break;
        last = t;
        v0 = v1;
        v1 = v;
      }
      float solid = 1.0 - see;
      if (solid > 0.002) {
        vec3 g2;
        vec3 c3;
        float from = h > AIR_TOP ? insideAir(d, h).x : 0.0;
        airlight(d, h, from, max(mean / solid, from + 1.0), 5, g2, c3);
        float share = solid * (1.0 - smoothstep(90000.0, 340000.0, t0) * low);
        layer = vec4((sum / solid * c3 + g2) * share, share);
        away = mean / solid;
      }
    }
    // Ice clouds 10 km up: long, thin, half-transparent streaks.
    {
      const float ICE = 10000.0;
      float yi = h - ICE;
      float ri = uR + ICE;
      float bi = (yi + ri) * d.y;
      float di = bi * bi - yi * (2.0 * ri + yi);
      float t = -1.0;
      if (yi > 0.0) { if (di > 0.0 && bi < 0.0) t = yi * (2.0 * ri + yi) / (-bi + sqrt(di)); }
      else t = -bi + sqrt(max(di, 0.0));
      if (t > 0.0 && (end < 0.0 || t < end) && t < 600000.0) {
        float high = smoothstep(CLOUD_HIGH, 14000.0, h);
        vec2 q = uCam + d.xz * t + uTime * vec2(14.0, 5.0);
        // Along and across the wind up there: fibres are drawn out a dozen times longer than wide.
        vec2 s = vec2(q.x * 0.85 + q.y * 0.53, q.y * 0.85 - q.x * 0.53);
        float seen = t * uPixel / max(abs(d.y), 0.04);
        float sway = textureLod(uNoise, s / 260000.0, 0.0).r - 0.5;
        float drift = s.y + sway * 16000.0;
        float broad = textureLod(uNoise, vec2(s.x / 130000.0, drift / 38000.0), clamp(log2(seen / 148.0), 0.0, 8.0)).r;
        float fine = textureLod(uNoise, vec2(s.x / 36000.0 + broad * 0.5, drift / 7600.0 + broad * 0.9), clamp(log2(seen / 30.0), 0.0, 8.0)).g;
        float tufts = textureLod(uNoise, s / 47000.0 + 0.13, clamp(log2(seen / 184.0), 0.0, 8.0)).b;
        float sheet = textureLod(uClouds, s / 190000.0 + 0.4, 1.0).g;
        // Patches of streaks that begin and end, with plenty of clear blue between them.
        float veil = smoothstep(0.56, 0.95, sheet + (broad - 0.5) * 0.5) * smoothstep(0.30, 0.95, broad * 0.55 + fine * 0.30 + tufts * 0.30) * mix(0.15, 0.30, high) * (1.0 - smoothstep(200000.0, 600000.0, t));
        vec3 g2;
        vec3 c3;
        float from = h > AIR_TOP ? insideAir(d, h).x : 0.0;
        airlight(d, h, from, max(t, from + 1.0), 4, g2, c3);
        float forward = 0.8 + 1.6 * pow(max(dot(d, uSun), 0.0), 8.0);
        vec4 ice = vec4((uSunTop * sunThroughAir(ICE, uSun.y) * 0.17 * forward + uSkyLight * 0.12) * c3 + g2, 1.0) * veil;
        // From below the cumulus is in front of the ice; from above it is the other way round.
        layer = h < CLOUD_LOW ? layer + ice * (1.0 - layer.a) : ice + layer * (1.0 - ice.a);
        if (layer.a < 0.02 || away <= 0.0) away = t;
      }
    }
    outClouds = layer;
    outGlow = vec4(glow, away);
    outClear = vec4(clear, 1.0);
  }
`;

// ---------- second pass: the ground, the sun and the stars ----------

const worldFragment = /* glsl */ `
  uniform sampler2D uClouded;
  uniform sampler2D uGlow;
  uniform sampler2D uClear;
  uniform vec2 uScreen;
  ${worldCommon}
  void main() {
    vec3 d = normalize(vDir);
    vec3 ddx = dFdx(d);
    vec3 ddy = dFdy(d);
    float h = max(uAlt, 1.5);
    vec2 screen = gl_FragCoord.xy / uScreen;
    vec4 clouds = texture2D(uClouded, screen);
    vec4 air = texture2D(uGlow, screen);
    vec3 clear = texture2D(uClear, screen).rgb;
    vec3 glow = air.rgb;

    // The level ground is a sphere of Earth's radius under the camera, written so it stays precise.
    float b = (h + uR) * d.y;
    float c = h * (2.0 * uR + h);
    float disc = b * b - c;
    float tg = -1.0;
    if (disc > 0.0 && b < 0.0) tg = c / (-b + sqrt(disc));
    float edge;
    float hill = meetRelief(d, h, tg, edge);
    float end = hill > 0.0 ? hill : tg;

    vec3 col;
    if (end > 0.0) {
      col = clouds.a > 0.995 && hill < 0.0 ? vec3(0.0) : groundLight(d, ddx, ddy, end, h, hill > 0.0);
      vec3 behind = air.rgb;
      if (hill > 0.0 && tg > 0.0) {
        // The air was worked out as far as the level ground; a hill in front of it has less.
        clear = pow(clear, vec3(hill / tg));
        glow *= (1.0 - exp(-hill / 22000.0)) / (1.0 - exp(-tg / 22000.0));
      } else if (hill > 0.0) airlight(d, h, 0.0, end, 7, glow, clear);
      col = col * clear + glow;
      if (hill > 0.0 && edge < 1.0) col = mix(behind, col, edge);
      if (hill > 0.0 && air.a > hill) clouds *= 1.0 - edge;
    } else {
      float mu = dot(d, uSun);
      float disc2 = smoothstep(0.999975, 0.999988, mu);
      col = glow + uSunTop * clear * (disc2 * 90.0 + pow(max(mu, 0.0), 2200.0) * 1.1 + pow(max(mu, 0.0), 160.0) * 0.05);
      // Stars, once the air above is too thin to glow.
      float dark = 1.0 - smoothstep(0.004, 0.05, dot(glow, vec3(0.33)));
      if (dark > 0.0 && h > 9000.0) {
        vec3 cell = d * 420.0;
        vec3 id = floor(cell);
        vec3 k = fract(sin(vec3(dot(id, vec3(12.9898, 78.233, 37.719)), dot(id, vec3(39.346, 11.135, 83.155)), dot(id, vec3(73.156, 52.235, 9.151)))) * 43758.5453);
        float spark = (1.0 - smoothstep(0.02, 0.16, length(fract(cell) - 0.25 - k.yzx * 0.5))) * step(0.972, k.x);
        col += vec3(0.86, 0.92, 1.0) * spark * (0.25 + 1.6 * k.y * k.y) * dark;
      }
    }
    gl_FragColor = vec4(col * (1.0 - clouds.a) + clouds.rgb, 1.0);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }
`;

// Work per pixel. Phones take fewer, longer steps.
export type WorldQuality = 'high' | 'low';
const STEPS: Record<WorldQuality, Record<string, number>> = {
  high: { RELIEF_STEPS: 52, PLANT_STEPS: 38, SHADE_STEPS: 5, CLOUD_STEPS: 34, AIR_STEPS: 14 },
  low: { RELIEF_STEPS: 40, PLANT_STEPS: 16, SHADE_STEPS: 0, CLOUD_STEPS: 10, AIR_STEPS: 9 },
};

const none = null as THREE.Texture | null;
const worldUniforms = () => ({
  uAlt: { value: 3 },
  uCam: { value: new THREE.Vector2() },
  uTime: { value: 0 },
  uPixel: { value: 0.0006 },
  uNear: { value: none }, uMid: { value: none }, uRegion: { value: none }, uGlobe: { value: none }, uWeather: { value: none },
  uCover: { value: none }, uHeight: { value: none }, uPeaks: { value: none }, uNoise: { value: none }, uCanopy: { value: none }, uClouds: { value: none }, uPlan: { value: none },
  uSkyMap: { value: none },
  uPad: { value: new THREE.Vector2() },
  uFlight: { value: new THREE.Vector2(1, 0) },
  uTurn: { value: new THREE.Vector2(1, 0) },
  uSpans: { value: new THREE.Vector4(1, 1, 1, 1) },
  uPadElevation: { value: 0 },
  uRelief: { value: 0 },
  uSkyline: { value: 0 },
  uPlants: { value: new THREE.Vector4(6, 96, 0.05, 0) },
  uLawn: { value: new THREE.Color(0.06, 0.09, 0.03) },
  uSoil: { value: new THREE.Color(0.2, 0.16, 0.1) },
  uClearing: { value: 440 },
  uSunLight: { value: new THREE.Color(3, 3, 3) },
  uSkyLight: { value: new THREE.Color(0.2, 0.3, 0.6) },
  uFlash: { value: new THREE.Vector4(0, 0, 0, 0) },
  uCloudiness: { value: new THREE.Vector3(0.45, 0, 6) },
  uSun: { value: new THREE.Vector3(0, 1, 0) },
  uSunTop: { value: new THREE.Vector3(1, 1, 1) },
  uHaze: { value: 1 },
  uMultiLow: { value: new THREE.Vector3() },
  uMultiHigh: { value: new THREE.Vector3() },
  uR: { value: 6371000 },
});

// The world around the pad: `ground` goes on a dome around the camera in the main scene, and
// `renderSky` has to be called every frame before that scene is drawn.
export function createWorld(quality: WorldQuality) {
  const uniforms = worldUniforms();
  const target = new THREE.WebGLRenderTarget(4, 4, { count: 3, type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: false });
  const sky = new THREE.ShaderMaterial({
    glslVersion: THREE.GLSL3, vertexShader: worldVertex, fragmentShader: skyFragment, defines: STEPS[quality], uniforms,
    side: THREE.BackSide, depthWrite: false, depthTest: false,
  });
  const ground = new THREE.ShaderMaterial({
    vertexShader: worldVertex, fragmentShader: worldFragment, defines: STEPS[quality], side: THREE.BackSide, depthWrite: false,
    // The values are shared with the sky pass; only the pictures it produced are added.
    uniforms: { ...uniforms, uClouded: { value: target.textures[0] }, uGlow: { value: target.textures[1] }, uClear: { value: target.textures[2] }, uScreen: { value: new THREE.Vector2(1, 1) } },
  });
  const geometry = new THREE.SphereGeometry(50, 48, 24);
  const dome = new THREE.Mesh(geometry, sky);
  dome.frustumCulled = false;
  const scene = new THREE.Scene();
  scene.add(dome);
  const share = quality === 'high' ? 0.5 : 0.42;
  return {
    uniforms, ground, geometry, scene,
    renderSky(gl: THREE.WebGLRenderer, camera: THREE.PerspectiveCamera) {
      const { width, height } = gl.domElement;
      const scale = Math.min(1, Math.max(share, 460 / height));
      const w = Math.max(4, Math.round(width * scale));
      const h = Math.max(4, Math.round(height * scale));
      if (target.width !== w || target.height !== h) target.setSize(w, h);
      ground.uniforms.uScreen.value.set(width, height);
      const full = uniforms.uPixel.value;
      uniforms.uPixel.value = full / scale;
      dome.position.copy(camera.position);
      dome.updateMatrixWorld();
      camera.updateMatrixWorld();
      const before = gl.getRenderTarget();
      gl.setRenderTarget(target);
      gl.render(scene, camera);
      gl.setRenderTarget(before);
      uniforms.uPixel.value = full;
    },
    dispose() { sky.dispose(); ground.dispose(); geometry.dispose(); target.dispose(); },
  };
}
export type World = ReturnType<typeof createWorld>;
