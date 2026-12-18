import type { Evidence } from './sites';

// Places on Earth the mission can leave from.
//
// Three are working spaceports, one is proposed and one is invented for this simulator. That
// difference matters, so every site carries its status and an evidence tag, and the texts
// (launchSite.<id>.* in the locale files) say it in words. The pad, the tower and the rocket are
// the same conceptual ones everywhere; the coast, the sea and the mountains are real.
//
// Checked in December 2026:
// - Kennedy: NASA Launch Complex 39B. Psyche (2023) and Europa Clipper (2024) left from pad 39A.
// - Kourou: the Ariane 6 pad, ELA-4, first flight on 9 July 2024. Webb and JUICE left from the
//   Ariane 5 pad next to it. ESA: launches to the north and to the east over the Atlantic.
// - Wenchang: Long March 5 pad LC-101. First launch at the site in June 2016; Tianwen-1 left for
//   Mars from this pad on 23 July 2020.
// - Biak: Indonesia's research agency BRIN proposes a spaceport near Saukobye on the north coast.
//   A memorandum of understanding was signed in June 2026. Local opinion is divided.
// - Lombok: no spaceport is planned there. BRIN's candidates are Biak and Morotai.

export type LaunchSiteId = 'lombok' | 'biak' | 'kourou' | 'kennedy' | 'wenchang';
export type LaunchSiteStatus = 'operational' | 'proposed' | 'hypothetical';

export interface LaunchSite {
  id: LaunchSiteId;
  // Proper names stay in Latin script in every language.
  name: string;
  shortName: string;
  // ISO 3166 region code; the interface shows the country in the player's language.
  region: string;
  lat: number;
  lon: number;
  coords: string;
  status: LaunchSiteStatus;
  tag: Evidence;
  // Compass bearing of the flight once the tower is cleared, in degrees. MODELLED: a plausible
  // direction over open sea, not a published trajectory.
  flight: number;
  // Source titles are the titles of the linked pages and are not translated.
  sources: { label: string; url: string }[];
}

export const LAUNCH_SITES: LaunchSite[] = [
  {
    id: 'lombok',
    name: 'Lombok',
    shortName: 'Lombok',
    region: 'ID',
    lat: -8.8875,
    lon: 116.5405,
    coords: '8.9° S · 116.5° E',
    status: 'hypothetical',
    tag: 'GAMEPLAY',
    flight: 200,
    sources: [
      { label: 'Antara · Indonesia’s spaceport candidates', url: 'https://en.antaranews.com/news/374713/indonesia-eyes-us200-million-yearly-from-spaceport-project-ariksa' },
    ],
  },
  {
    id: 'biak',
    name: 'Biak',
    shortName: 'Biak',
    region: 'ID',
    lat: -0.9,
    lon: 136.061,
    coords: '0.9° S · 136.1° E',
    status: 'proposed',
    tag: 'OBSERVED',
    flight: 90,
    sources: [
      { label: 'Devpolicy · Biak’s spaceport future', url: 'https://devpolicy.org/biaks-spaceport-future-between-opportunity-and-uncertainty-20260810/' },
      { label: 'CNBC Indonesia · BRIN dan bandar antariksa Biak', url: 'https://www.cnbcindonesia.com/tech/20260112121528-37-701540/alasan-brin-kejar-bangun-lokasi-peluncuran-roket-di-biak' },
    ],
  },
  {
    id: 'kourou',
    name: 'Guiana Space Centre',
    shortName: 'Kourou',
    region: 'GF',
    lat: 5.26258,
    lon: -52.79074,
    coords: '5.3° N · 52.8° W',
    status: 'operational',
    tag: 'OBSERVED',
    flight: 90,
    sources: [
      { label: 'ESA · Europe’s Spaceport', url: 'https://www.esa.int/Enabling_Support/Space_Transportation/Europe_s_Spaceport' },
      { label: 'ESA · Ariane 6: the launch zone', url: 'https://www.esa.int/Enabling_Support/Space_Transportation/Ariane/Ariane_6_the_launch_zone' },
    ],
  },
  {
    id: 'kennedy',
    name: 'Kennedy Space Center',
    shortName: 'Kennedy',
    region: 'US',
    lat: 28.6272,
    lon: -80.6208,
    coords: '28.6° N · 80.6° W',
    status: 'operational',
    tag: 'OBSERVED',
    flight: 90,
    sources: [
      { label: 'NASA · Kennedy Space Center', url: 'https://www.nasa.gov/kennedy/' },
      { label: 'NASA · Launch Services Program launch archive', url: 'https://www.nasa.gov/reference/lsp-primary-launches-archive/' },
    ],
  },
  {
    id: 'wenchang',
    name: 'Wenchang Space Launch Site',
    shortName: 'Wenchang',
    region: 'CN',
    lat: 19.61449,
    lon: 110.95113,
    coords: '19.6° N · 111.0° E',
    status: 'operational',
    tag: 'OBSERVED',
    flight: 97,
    sources: [
      { label: 'Wikipedia · Wenchang Space Launch Site', url: 'https://en.wikipedia.org/wiki/Wenchang_Space_Launch_Site' },
      { label: 'Wikipedia · Tianwen-1', url: 'https://en.wikipedia.org/wiki/Tianwen-1' },
    ],
  },
];

export const DEFAULT_LAUNCH_SITE: LaunchSiteId = 'lombok';

export const isLaunchSiteId = (value: unknown): value is LaunchSiteId => LAUNCH_SITES.some((site) => site.id === value);

export const launchSiteById = (id: LaunchSiteId | null | undefined) => LAUNCH_SITES.find((site) => site.id === id) ?? LAUNCH_SITES[0];

// Earth turns once in 86,164 s, so the ground at the equator moves east at 465 m/s and more
// slowly toward the poles. A rocket flying east keeps that speed for free. MODELLED: it is the
// cosine of the latitude, nothing else.
const EQUATOR_SPEED = (2 * Math.PI * 6378137) / 86164.1;
export const spinSpeed = (site: LaunchSite) => Math.round(EQUATOR_SPEED * Math.cos((site.lat * Math.PI) / 180));

// How much of that speed points along the flight. Flying south-south-west, as the invented
// Lombok pad must to stay clear of the islands to its east, even costs a little.
export const spinGain = (site: LaunchSite) => Math.round(spinSpeed(site) * Math.sin((site.flight * Math.PI) / 180));

const STORAGE_KEY = 'mars2100.launchSite.v1';

export function storedLaunchSite(): LaunchSiteId | null {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return isLaunchSiteId(value) ? value : null;
  } catch {
    return null;
  }
}

export function rememberLaunchSite(id: LaunchSiteId) {
  try {
    window.localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // Not remembered; the choice still applies for this session.
  }
}
