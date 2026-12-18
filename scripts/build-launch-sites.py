#!/usr/bin/env python3
"""Rebuilds the launch-site maps in public/textures/earth/sites/ from open satellite data.

    python3 scripts/build-launch-sites.py [work-dir] [site ...]

Needs Python 3.9+ with Pillow, numpy and scipy (pip install pillow numpy scipy) and network
access on the first run. Downloads (about 12 MB) are cached in the work directory (default:
.earth-cache/, which is git-ignored), so a second run does not fetch them again.

Sources:
- Sentinel-2 cloudless 2016 by EOX IT Services GmbH, https://s2maps.eu (contains modified
  Copernicus Sentinel data 2016 & 2017), CC BY 4.0. 10 m natural colour. The ground around
  each pad and the wider region.
- NASA GIBS, BlueMarble_ShadedRelief_Bathymetry (Blue Marble: Next Generation, 500 m): the
  ground out to 500 km.
- Terrain Tiles on AWS (https://registry.opendata.aws/terrain-tiles): elevation, here from
  SRTM (courtesy of the U.S. Geological Survey) with ETOPO1 (NOAA) for the sea floor.

What is changed, and why (so nobody mistakes the result for raw data):
- Open water is repainted: smoothed near the coast, then blending into one deep-sea colour. The
  mosaic joins many dates, which leaves patches of different waves and glint on the sea, and
  Blue Marble paints the sea floor. Water near the shore (reefs, sandbars, silt) keeps its detail.
- Small leftover clouds over land are filled in from the ground around them, and old cloud
  shadows are evened out.
- The blue haze of the air is taken out of the forests. Brightness follows one tone curve for
  every site, and Blue Marble is matched to Sentinel-2.
- Elevation is median-filtered (SRTM has single-cell spikes) and water is set to 0.

Output per site (north up, equirectangular, centred on the pad):
- <id>-near-<2k|1k>.webp    colour, 24.6 km across (12 m per pixel at 2k)
- <id>-mid-<2k|1k>.webp     colour, 196.6 km across
- <id>-region-1k.webp       colour, 1,000 km across
- <id>-cover-1k.webp        24.6 km across. Red: height of the plant cover, green: water,
                            blue: bare or built ground. Worked out from the colours (MODELLED).
- <id>-height-<1k|512>.png  elevation, 122.9 km across: metres = red * 256 + green - 1000
The spans are repeated in src/scene/earthData.ts and the pads in src/mission/launchSites.ts;
change them together.
"""

import io
import math
import sys
import time
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image
from scipy import ndimage as ndi

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public' / 'textures' / 'earth' / 'sites'
WORK = ROOT / '.earth-cache'

KM_PER_DEGREE = 111.1949  # on a sphere with Earth's mean radius, as in the scene
NEAR_KM, MID_KM, REGION_KM, HEIGHT_KM = 12.288, 98.304, 500.0, 61.44  # half-widths
SIZE = 2048

EOX = 'https://tiles.maps.eox.at/wms'
GIBS = 'https://gibs.earthdata.nasa.gov/wms/epsg4326/best/wms.cgi'
DEM = 'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'

# Pad position and elevation zoom; whether to look for leftover clouds; how strongly to even out
# old cloud shadows; the brightness at which green ground stops being forest; and how far
# offshore (km) the coastal water colour starts and ends its blend into the deep sea.
SITES = {
    'lombok': dict(lat=-8.8875, lon=116.5405, zoom=11, clouds=True, even=0.0, forest=0.30, open_sea=(0.7, 3.5)),
    'biak': dict(lat=-0.9000, lon=136.0610, zoom=11, clouds=True, even=0.7, forest=0.30, open_sea=(0.35, 1.8)),
    'kourou': dict(lat=5.26258, lon=-52.79074, zoom=10, clouds=True, even=0.5, forest=0.32, open_sea=(14.0, 55.0), silt=True),
    'kennedy': dict(lat=28.6272, lon=-80.6208, zoom=10, clouds=True, even=0.3, forest=0.30, open_sea=(1.5, 14.0)),
    'wenchang': dict(lat=19.61449, lon=110.95113, zoom=10, clouds=False, even=0.0, forest=0.34, open_sea=(5.0, 30.0)),
}
DEEP_SEA = np.array([0.045, 0.150, 0.265], np.float32)  # sRGB: clear, deep tropical water


# ---------- downloads ----------

def box(site, half_km):
    a = half_km / KM_PER_DEGREE
    o = a / math.cos(math.radians(site['lat']))
    return site['lon'] - o, site['lat'] - a, site['lon'] + o, site['lat'] + a


def download(job):
    url, path = job
    if path.exists() and path.stat().st_size > 300:
        return
    for attempt in range(5):
        try:
            request = urllib.request.Request(url, headers={'User-Agent': 'mars-2100-texture-build'})
            data = urllib.request.urlopen(request, timeout=90).read()
            Image.open(io.BytesIO(data)).load()
            path.write_bytes(data)
            return
        except Exception as error:  # noqa: BLE001 - retry any network or decode error
            last = error
            time.sleep(1.5 * (attempt + 1))
    raise SystemExit(f'Could not fetch {path.name}: {last}')


def wms_jobs(base, layer, bounds, name, latest, tile=1024):
    west, south, east, north = bounds
    jobs = []
    for ty in range(0, SIZE, tile):
        for tx in range(0, SIZE, tile):
            x0, x1 = (west + (east - west) * v / SIZE for v in (tx, tx + tile))
            y1, y0 = (north - (north - south) * v / SIZE for v in (ty, ty + tile))
            query = {'SERVICE': 'WMS', 'REQUEST': 'GetMap', 'STYLES': '', 'LAYERS': layer, 'FORMAT': 'image/jpeg', 'WIDTH': tile, 'HEIGHT': tile}
            if latest:  # WMS 1.3.0 with EPSG:4326 orders the box as minLat, minLon, maxLat, maxLon
                query.update(VERSION='1.3.0', CRS='EPSG:4326', BBOX=f'{y0:.7f},{x0:.7f},{y1:.7f},{x1:.7f}')
            else:
                query.update(VERSION='1.1.1', SRS='EPSG:4326', BBOX=f'{x0:.7f},{y0:.7f},{x1:.7f},{y1:.7f}')
            jobs.append((f'{base}?{urllib.parse.urlencode(query)}', WORK / f'{name}-{tx}-{ty}.jpg'))
    return jobs


def tile_x(lon, zoom):
    return (lon + 180) / 360 * 2 ** zoom


def tile_y(lat, zoom):
    return (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * 2 ** zoom


def fetch(name, site):
    WORK.mkdir(parents=True, exist_ok=True)
    jobs = wms_jobs(EOX, 's2cloudless', box(site, NEAR_KM), f'{name}-near', False)
    jobs += wms_jobs(EOX, 's2cloudless', box(site, MID_KM), f'{name}-mid', False)
    jobs += wms_jobs(GIBS, 'BlueMarble_ShadedRelief_Bathymetry', box(site, REGION_KM), f'{name}-region', True)
    west, south, east, north = box(site, HEIGHT_KM)
    zoom = site['zoom']
    for x in range(int(tile_x(west, zoom)), int(tile_x(east, zoom)) + 1):
        for y in range(int(tile_y(north, zoom)), int(tile_y(south, zoom)) + 1):
            jobs.append((DEM.format(z=zoom, x=x, y=y), WORK / f'{name}-dem-{zoom}-{x}-{y}.png'))
    with ThreadPoolExecutor(8) as pool:
        list(pool.map(download, jobs))


def stitch(name, tile=1024):
    image = Image.new('RGB', (SIZE, SIZE))
    for ty in range(0, SIZE, tile):
        for tx in range(0, SIZE, tile):
            image.paste(Image.open(WORK / f'{name}-{tx}-{ty}.jpg').convert('RGB'), (tx, ty))
    return np.asarray(image, np.float32) / 255


# ---------- elevation ----------

def elevation(name, site, half_km, size):
    """Metres above sea level on a grid centred on the pad; the sea floor is negative."""
    zoom = site['zoom']
    west, south, east, north = box(site, HEIGHT_KM)
    x0, x1 = int(tile_x(west, zoom)), int(tile_x(east, zoom))
    y0, y1 = int(tile_y(north, zoom)), int(tile_y(south, zoom))
    mosaic = np.zeros((256 * (y1 - y0 + 1), 256 * (x1 - x0 + 1)), np.float32)
    for x in range(x0, x1 + 1):
        for y in range(y0, y1 + 1):
            rgb = np.asarray(Image.open(WORK / f'{name}-dem-{zoom}-{x}-{y}.png').convert('RGB'), np.float32)
            mosaic[256 * (y - y0):256 * (y - y0) + 256, 256 * (x - x0):256 * (x - x0) + 256] = rgb[..., 0] * 256 + rgb[..., 1] + rgb[..., 2] / 256 - 32768
    # Single-cell spikes and pits: keep a cell only if its neighbourhood agrees with it.
    median = ndi.median_filter(mosaic, 5)
    mosaic = np.where(np.abs(mosaic - median) > 40 + 0.12 * np.abs(median), median, mosaic)
    w, s, e, n = box(site, half_km)
    step = (np.arange(size) + 0.5) / size
    lon = w + (e - w) * step
    lat = n - (n - s) * step
    px = np.array([tile_x(v, zoom) for v in lon]) * 256 - x0 * 256 - 0.5
    py = np.array([tile_y(v, zoom) for v in lat]) * 256 - y0 * 256 - 0.5
    yy, xx = np.meshgrid(py, px, indexing='ij')
    return ndi.map_coordinates(mosaic, [yy, xx], order=1, mode='nearest')


# ---------- colour ----------

def to_linear(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def to_srgb(c):
    c = np.clip(c, 0, 1)
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)


LUMA = np.array([0.2126, 0.7152, 0.0722], np.float32)


def tone(image):
    """Lifts the dark satellite picture and rolls off sand and concrete instead of clipping them."""
    linear = to_linear(image) * 2.6
    luma = (linear @ LUMA)[..., None]
    linear = linear * (1 + 0.25 * luma) / (1 + 1.05 * luma)
    return to_srgb(linear).astype(np.float32)


def clear_air(image, water):
    """Takes the blue haze of the air out of dark ground. Forest is the reference: its real
    colour is close to 0.55 : 1 : 0.38 (red : green : blue), here it reads much bluer."""
    linear = to_linear(image)
    luma = linear @ LUMA
    leafy = ~water & (linear[..., 1] > linear[..., 0] * 1.25) & (linear[..., 1] > linear[..., 2])
    if leafy.sum() < 5000:
        return image
    limit = np.percentile(luma[leafy], 45)
    forest = linear[leafy & (luma <= limit)].mean(axis=0)
    shift = np.array([min(0.62 * forest[1] - forest[0], 0.02), 0.0, 0.42 * forest[1] - forest[2]], np.float32)
    weight = ((1 - ramp(luma, forest[1] * 1.6, forest[1] * 7)) * ~water)[..., None]
    return to_srgb(np.maximum(linear + shift * weight, linear * 0.3)).astype(np.float32)


def even_out(image, water, sigma, strength):
    """Evens out broad dark blotches (cloud shadows from the days the picture was taken)."""
    if strength <= 0:
        return image
    luma = image @ LUMA
    broad = smooth(luma, (~water).astype(np.float32), sigma)
    target = np.median(broad[~water])
    gain = np.clip((target / np.maximum(broad, 0.02)) ** strength, 0.75, 1.7)
    return np.where(water[..., None], image, np.clip(image * gain[..., None], 0, 1)).astype(np.float32)


def smooth(values, weight, sigma):
    """Gaussian blur that only looks at pixels with weight, so colours do not leak across a mask."""
    total = ndi.gaussian_filter(weight.astype(np.float32), sigma) + 1e-5
    if values.ndim == 2:
        return ndi.gaussian_filter(values * weight, sigma) / total
    return np.stack([ndi.gaussian_filter(values[..., i] * weight, sigma) / total for i in range(values.shape[2])], axis=2)


def ramp(x, a, b):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def looks_wet(image, sea, land):
    """0..1, from colour. `sea` and `land` are places we are sure about: they teach a small
    quadratic classifier what water looks like at this site (blue at Biak, brown at Kourou)."""
    r, g, b = (ndi.gaussian_filter(image[..., i], 0.8) for i in range(3))
    luma = (r + g + b) / 3
    rough = np.sqrt(np.maximum(ndi.gaussian_filter(luma ** 2, 3) - ndi.gaussian_filter(luma, 3) ** 2, 0))
    features = np.stack([r, g, b, r * r, g * g, b * b, r * g, r * b, g * b, rough, np.ones_like(r)], axis=-1)
    rng = np.random.default_rng(7)
    picks = [rng.choice(np.flatnonzero(m), min(40000, int(m.sum())), replace=False) for m in (sea, land)]
    flat = features.reshape(-1, features.shape[-1])
    x = np.concatenate([flat[p] for p in picks])
    y = np.concatenate([np.ones(len(picks[0])), np.zeros(len(picks[1]))])
    weights = np.linalg.solve(x.T @ x + 1e-3 * np.eye(x.shape[1]), x.T @ y)
    return np.clip(flat @ weights, 0, 1).reshape(r.shape)


def near_water(image, ground, silt):
    """Water in the near map: the sea from elevation, its edge and inland water from colour."""
    low = drop_specks(ground <= 0.3, 6000)
    if silt:
        # Brown, silty water reads as land in the elevation data (up to 20 m here). It is smooth, not
        # green, and connected to the open sea; the forest behind the beach keeps it from spreading.
        tint = np.stack([ndi.gaussian_filter(image[..., i], 2.5) for i in range(3)], axis=-1)
        grey = tint.mean(axis=2)
        plain = (2 * tint[..., 1] - tint[..., 0] - tint[..., 2]) / np.maximum(grey, 0.03) < 0.36
        calm = np.sqrt(np.maximum(ndi.gaussian_filter(image.mean(axis=2) ** 2, 4) - ndi.gaussian_filter(image.mean(axis=2), 4) ** 2, 0)) < 0.024
        low = ndi.binary_propagation(ndi.binary_erosion(low, iterations=6), mask=ndi.binary_opening(plain & calm & (ground < 30), iterations=2) | low)
    offshore = ndi.distance_transform_edt(low)
    inland = ndi.distance_transform_edt(~low)
    sure_sea = offshore > 20  # 240 m from anything the elevation data calls land
    sure_land = inland > 14
    wet = looks_wet(image, sure_sea, sure_land & (ground > 3))
    # At the edge, compare each pixel with the water and the land right next to it.
    sea_here = smooth(image, sure_sea, 30)
    land_here = smooth(image, sure_land, 30)
    to_sea = np.sqrt(((image - sea_here) ** 2).sum(axis=2))
    to_land = np.sqrt(((image - land_here) ** 2).sum(axis=2))
    closer = to_land / (to_land + to_sea + 1e-4)
    bright = image.mean(axis=2) > sea_here.mean(axis=2) + 0.11  # sand and surf
    slope = ramp(offshore - inland, -14, 20)
    edge = ndi.gaussian_filter(closer * 0.7 + slope * 0.3, 0.8) > 0.52
    pond = (wet > 0.72) & (ground < 6)
    water = np.where(sure_sea, True, np.where(sure_land, pond, edge & ~bright))
    water = drop_specks(ndi.gaussian_filter(water.astype(np.float32), 0.9) > 0.5, 140)
    return ~drop_specks(~water, 6000 if silt else 200)


def drop_specks(mask, smallest):
    labels, count = ndi.label(mask)
    if not count:
        return mask
    sizes = ndi.sum(mask, labels, np.arange(count + 1))
    return sizes[labels] >= smallest


def clean_water(image, water, km_per_px, sigma, open_sea):
    """Repaints open water. Near the shore the detail stays, then the colour is smoothed, and far
    out it becomes one deep-sea colour."""
    offshore = ndi.distance_transform_edt(water) * km_per_px
    fine = smooth(image, water, 2)
    if open_sea[1] < 20:
        # Clear water: take the grey glint out, so that depth, reefs and sand set the colour.
        open_water = water & (offshore > min(open_sea[1], offshore.max() * 0.6))
        if open_water.sum() > 1000:
            fine = np.clip(fine - (np.median(fine[open_water], axis=0) - DEEP_SEA), DEEP_SEA * 0.7, 1)
    soft = smooth(fine, water, sigma)
    calm = ramp(offshore, 0.25, 1.1)[..., None]
    deep = ramp(offshore, *open_sea)[..., None]
    sea = (fine * (1 - calm) + soft * calm) * (1 - deep) + DEEP_SEA * deep
    edge = ndi.gaussian_filter(water.astype(np.float32), 0.7)[..., None]
    return image * (1 - edge) + sea * edge


def fill_clouds(image, water, keep_out, size_px, bright, grow=6):
    """Leftover clouds over land: bright, colourless and soft-edged. Filled from the ground around."""
    high, low = image.max(axis=2), image.min(axis=2)
    grey = 1 - (high - low) / np.maximum(high, 1e-3)
    around = ndi.gaussian_filter(np.where(water, 0, low), size_px * 3) / (ndi.gaussian_filter((~water).astype(np.float32), size_px * 3) + 1e-4)
    cloud = (ndi.gaussian_filter(low, 1.5) > around + bright) & (ndi.gaussian_filter(grey, 1.5) > 0.6) & ~water & ~keep_out
    cloud = ndi.binary_opening(cloud, iterations=2)
    cloud = ndi.binary_dilation(cloud, iterations=grow) & ~water & ~keep_out
    ground = ~cloud & ~water
    base = smooth(image, ground, size_px)
    # Borrow fine texture from a patch of clear ground nearby, so the fill is not a flat smear.
    detail = image - smooth(image, ground, 6)
    detail = np.where(ground[..., None], detail, 0)
    borrowed = np.roll(detail, (size_px * 2, size_px * 3), axis=(0, 1))
    soft = ndi.gaussian_filter(cloud.astype(np.float32), 3)[..., None]
    return image * (1 - soft) + np.clip(base + borrowed * 0.8, 0, 1) * soft, cloud


def match(image, reference, mask):
    """Gain that makes the average colour of `image` inside the mask equal the reference's."""
    if mask.sum() < 500:
        return np.ones(3, np.float32)
    return ((reference[mask].mean(axis=0) + 0.01) / (image[mask].mean(axis=0) + 0.01)).astype(np.float32)


def centre_crop(image, half_km, inner_km, size):
    """The middle inner_km of a map that is half_km wide, resampled to size."""
    n = image.shape[0]
    half = n / 2 * inner_km / half_km
    picture = Image.fromarray((np.clip(image, 0, 1) * 255).astype(np.uint8))
    return np.asarray(picture.resize((size, size), Image.BICUBIC, box=(n / 2 - half, n / 2 - half, n / 2 + half, n / 2 + half)), np.float32) / 255


# ---------- output ----------

def save(array, name, sizes, quality):
    OUT.mkdir(parents=True, exist_ok=True)
    picture = Image.fromarray((np.clip(array, 0, 1) * 255 + 0.5).astype(np.uint8))
    for label, size in sizes:
        image = picture if picture.size[0] == size else picture.resize((size, size), Image.LANCZOS)
        path = OUT / (f'{name}-{label}.webp')
        image.save(path, 'WEBP', quality=quality, method=6)
        print(f'  {path.name}: {path.stat().st_size // 1024} KB')


def save_height(metres, name, sizes):
    OUT.mkdir(parents=True, exist_ok=True)
    for label, size in sizes:
        grid = metres if metres.shape[0] == size else ndi.zoom(metres, size / metres.shape[0], order=1)
        value = np.clip(np.round(grid) + 1000, 0, 65535).astype(np.uint16)
        rgb = np.stack([value >> 8, value & 255, np.zeros_like(value)], axis=-1).astype(np.uint8)
        path = OUT / f'{name}-height-{label}.png'
        Image.fromarray(rgb).save(path, 'PNG', optimize=True)
        print(f'  {path.name}: {path.stat().st_size // 1024} KB, {grid.min():.0f} to {grid.max():.0f} m')


def build(name, site):
    print(name)
    fetch(name, site)
    near, mid, region = (stitch(f'{name}-{part}') for part in ('near', 'mid', 'region'))
    ground = elevation(name, site, NEAR_KM, SIZE)
    grid = (np.arange(SIZE) - SIZE / 2 + 0.5) / (SIZE / 2)
    from_pad = np.hypot(*np.meshgrid(grid, grid)) * NEAR_KM  # km

    water = near_water(near, ground, site.get('silt', False))
    if site['clouds']:
        near, _ = fill_clouds(near, water, from_pad < 1.6, 26, 0.10)
    near = clear_air(tone(near), water)
    near = even_out(even_out(near, water, 40, site['even']), water, 13, site['even'] * 0.75)
    near = clean_water(near, water, NEAR_KM * 2 / SIZE, 40, site['open_sea'])

    # Wider region. Blue Marble says where the sea is, colour refines the coast.
    region_water = (region[..., 2] - region[..., 0] > 0.085) | ((region[..., 2] > region[..., 0] * 1.35) & (region[..., 2] > region[..., 1] * 1.12))
    region_water = ~drop_specks(~region_water, 9)
    region_sea = centre_crop(np.repeat(ndi.gaussian_filter(region_water.astype(np.float32), 0.7)[..., None], 3, axis=2), REGION_KM, MID_KM, SIZE)[..., 0]
    mid_wet = looks_wet(mid, ndi.binary_erosion(region_sea > 0.9, iterations=20), ndi.binary_erosion(region_sea < 0.1, iterations=10))
    sure = ndi.distance_transform_edt(region_sea > 0.5) > 30  # 3 km from any land in Blue Marble
    mid_water = drop_specks((ndi.gaussian_filter(mid_wet * 0.55 + region_sea * 0.45, 0.8) > 0.5) | sure, 40)
    mid_water = ~drop_specks(~mid_water, 12)
    if site['clouds']:
        mid, _ = fill_clouds(mid, mid_water, np.zeros_like(mid_water), 16, 0.085, 6)
    mid = clear_air(tone(mid), mid_water)
    mid = even_out(even_out(mid, mid_water, 60, site['even']), mid_water, 12, site['even'])
    mid = clean_water(mid, mid_water, MID_KM * 2 / SIZE, 14, site['open_sea'])

    # Blue Marble, matched to Sentinel-2 over land where they overlap. Its sea-floor shading
    # would look like land under the water, so the sea gets the same deep colour, and only
    # shallow, turquoise water keeps its own.
    region = tone(region)
    inner = centre_crop(region, REGION_KM, MID_KM, SIZE)
    region = np.where(region_water[..., None], region, np.clip(region * match(inner, mid, ~mid_water), 0, 1))
    reef = ramp(region[..., 1] - region[..., 2] * 0.86, 0.0, 0.14) * ramp(region.mean(axis=2), 0.42, 0.62)
    region = clean_water(np.where((region_water & (reef < 0.4))[..., None], DEEP_SEA * 1.12, region), region_water, REGION_KM * 2 / SIZE, 1.2, (400, 900))

    # Plant cover, from colour: how green, and how dark (closed forest is darker than grass).
    r, g, b = (ndi.gaussian_filter(near[..., i], 1.2) for i in range(3))
    luma = 0.3 * r + 0.59 * g + 0.11 * b
    green = ramp((2 * g - r - b) / np.maximum(luma, 0.05), 0.32, 0.95)
    dark = 1 - ramp(luma, site['forest'], site['forest'] + 0.2)
    bare = ramp(luma, 0.42, 0.66) * (1 - green)
    shore = ndi.gaussian_filter(water.astype(np.float32), 0.8)
    plants = np.clip(green * (0.3 + 0.7 * dark), 0, 1) * (1 - bare) * (1 - ramp(shore, 0.02, 0.3))
    cover = np.stack([plants, shore, bare * (1 - shore)], axis=-1)

    height = np.maximum(elevation(name, site, HEIGHT_KM, 1024), 0)
    height = np.where(height < 12, ndi.gaussian_filter(height, 1.2), height)

    save(near, f'{name}-near', [('2k', 2048), ('1k', 1024)], 84)
    save(mid, f'{name}-mid', [('2k', 2048), ('1k', 1024)], 82)
    save(region, f'{name}-region', [('1k', 1024)], 82)
    save(cover, f'{name}-cover', [('1k', 1024)], 80)
    save_height(height, name, [('1k', 1024), ('512', 512)])


if __name__ == '__main__':
    names = [arg for arg in sys.argv[1:] if arg in SITES]
    paths = [arg for arg in sys.argv[1:] if arg not in SITES]
    if paths:
        WORK = Path(paths[0])
    for key in names or SITES:
        build(key, SITES[key])
    print('Done. Maps are in', OUT)
