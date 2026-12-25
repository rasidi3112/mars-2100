import type { SiteId } from '../mission/sites';

// The ground of the three landing points, measured from orbit (scripts/build-landing-sites.py).
//
// OBSERVED: six squares, one inside the other, share the landing point as their centre. From fine to
// wide: HiRISE photographs at 31 cm and 2.5 m per pixel, CTX at 6 m and 16 m, then CTX, THEMIS and
// the Viking mosaic at 96 m and 256 m. Heights: HiRISE stereo (1 m posts), CTX stereo (20 m), and the
// HRSC/MOLA blend. The Sun stands where it stood when HiRISE took the photograph, so that the
// shadows in the picture and the shadows drawn by the simulator fall the same way.
//
// Jezero: the spot where Perseverance landed. Elysium: the spot where InSight landed. Utopia: a flat
// place between ice-loss hollows, inside the region where radar found buried ice.
//
// MODELLED: how dusty the air is that afternoon (`dust`, optical depth).

export const PHOTO_SPANS = [640, 5120, 12288, 32768, 196608, 786432] as const; // metres
export const HEIGHT_SPANS = [640, 5120, 32768, 196608, 786432] as const;
// The widest square lies back along the flight path, under the entry.
export const WIDE_OFFSET: [number, number] = [-295184, -53538];

export interface MarsSite {
  lat: number;
  lon: number;
  elevation: number; // m, MOLA
  sun: { bearing: number; elevation: number; time: string }; // time: local true solar time
  photo: readonly (readonly [number, number])[]; // darkest and brightest value of each picture (reflectance at 700 nm)
  globe: readonly [number, number]; // links the global Viking map to the same scale
  height: readonly (readonly [number, number, number])[]; // lowest value, step, grid size
  dust: number;
  exposure: number;
  rocks: number; // share of the ground covered by rocks (Golombek & Rapp's k)
  boulders: number;
}

export const MARS_SITES: Record<SiteId, MarsSite> = {
  jezero: {
    lat: 18.44463, lon: 77.45089, elevation: -2569, sun: { bearing: 267.4, elevation: 42.4, time: '15:14' },
    photo: [[0.0719, 0.1842], [0.0533, 0.2082], [0.0446, 0.239], [0.0359, 0.3074], [0.0439, 0.3267], [0.0417, 0.3659]], globe: [0.0324, 0.367],
    height: [[-7, 0.005, 512], [-81, 0.025, 1024], [-158, 0.1, 512], [-1703, 0.5, 1024], [-1585, 1.0, 512]],
    dust: 0.45, exposure: 2.35, rocks: 0.045, boulders: 1,
  },
  elysium: {
    lat: 4.5024, lon: 135.6234, elevation: -2615.6, sun: { bearing: 287.2, elevation: 35.7, time: '15:36' },
    photo: [[0.1456, 0.2829], [0.1408, 0.2942], [0.0574, 0.3135], [0.149, 0.2715], [0.1313, 0.4], [0.0741, 0.4283]], globe: [0.0407, 0.433],
    height: [[-10, 0.005, 512], [-46, 0.025, 1024], [-84, 0.1, 512], [-884, 0.5, 1024], [-1765, 1.0, 512]],
    dust: 0.62, exposure: 2.05, rocks: 0.03, boulders: 0.8,
  },
  utopia: {
    lat: 46.02, lon: 92.1, elevation: -4561.6, sun: { bearing: 240.5, elevation: 27, time: '15:23' },
    photo: [[0.1119, 0.2642], [0.1133, 0.2647], [0.0993, 0.2443], [0.1055, 0.2608], [0.0977, 0.3742], [0.1151, 0.3214]], globe: [0.0645, 0.372],
    height: [[-25, 0.005, 512], [-37, 0.025, 1024], [-69, 0.1, 512], [-136, 0.5, 1024], [-184, 1.0, 512]],
    dust: 0.5, exposure: 2.5, rocks: 0.06, boulders: 1,
  },
};
