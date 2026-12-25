#!/usr/bin/env python3
"""Builds the ground of the three landing sites from pictures and heights measured from orbit.

    python3 scripts/build-landing-sites.py [jezero elysium utopia] [--work DIR]

Writes public/textures/mars/landing/<site>-photo-*.webp, <site>-height-*.bin and <site>-rocks.bin,
and prints the numbers that belong in src/scene/marsSites.ts.

Needs Python 3.9+, numpy, scipy and Pillow with libtiff. The sources add up to several hundred
gigabytes, but only the parts around the landing points are read (about 250 MB per site, kept in
DIR so that a second run needs no network).

Sources, all from the USGS Astrogeology Science Center and free to use (CC0):
  HiRISE stereo pairs, 25 cm to 1 m per pixel, and their heights. NASA/JPL/University of Arizona.
  CTX stereo pairs, 5 to 6 m per pixel, and their heights. NASA/JPL/MSSS.
  THEMIS daytime infrared mosaic, 100 m per pixel. NASA/JPL/ASU.
  Viking colour mosaic (MDIM 2.1), 232 m per pixel. NASA/JPL/USGS.
  HRSC and MOLA blended heights, 200 m per pixel. ESA/DLR/FU Berlin and NASA/JPL/GSFC.

What is done to them. The pictures were taken on different days in different light, so each coarser
picture takes its brightness from the finer one inside it, and the finest is calibrated: HiRISE's
own scale gives the share of sunlight the ground reflects at 700 nm. Haze between the ground and the
spacecraft takes away contrast; it is put back until slopes in the picture are shaded as strongly as
the measured heights say they should be. Nothing is painted in.
"""

import argparse
import datetime
import gzip
import hashlib
import io
import json
import math
import os
import re
import struct
import tempfile
import time
import urllib.request
import zlib
from concurrent.futures import ThreadPoolExecutor

import numpy as np
from PIL import Image
from scipy import ndimage as nd

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, '..', 'public', 'textures', 'mars', 'landing')
WORK = None  # set by --work

RADIUS = 3396190.0  # metres: the sphere on which all these maps are drawn
HEADING = math.radians(100.28)  # direction of the flight at entry

# Squares around the landing point, fine to wide, in metres and pixels. The widest lies back along
# the flight path, under the entry.
SPANS = [640, 5120, 12288, 32768, 196608, 786432]
PIXELS = [2048, 2048, 2048, 2048, 2048, 3072]
QUALITY = [74, 72, 72, 76, 76, 68]
HEIGHT_SPANS = [640, 5120, 32768, 196608, 786432]
HEIGHT_STEPS = [0.005, 0.025, 0.1, 0.5, 1.0]
BACK = (-300e3 * math.sin(HEADING), 300e3 * math.cos(HEADING))

ARD = 'https://astrogeo-ard.s3-us-west-2.amazonaws.com/mars/mro/'
STEREO = ARD + 'hirise/controlled/dtm/'
SINGLE = ARD + 'hirise/uncontrolled/'
CTX = ARD + 'ctx/controlled/usgs/'
MOSAICS = 'https://asc-pds-services.s3.us-west-2.amazonaws.com/mosaic/'
VIKING = MOSAICS + 'Mars_Viking_MDIM21_ClrMosaic_global_232m.tif'
THEMIS = MOSAICS + 'Mars_MO_THEMIS-IR-Day_mosaic_global_100m_v12.tif'
HRSC_MOLA = MOSAICS + 'Mars/HRSC_MOLA_Blend/Mars_HRSC_MOLA_BlendDEM_Global_200mp_v2.tif'


def ctx(pair, picture='_orthoimage.tif', heights='_dtm.tif'):
    return CTX + f'{pair}/{pair}{picture}', CTX + f'{pair}/{pair}{heights}'


SITES = {
    # The spot where Perseverance landed.
    'jezero': {
        'lat': 18.44463, 'lon': 77.45089, 'time': '2016-05-19T08:25:36',
        'heights': STEREO + 'ESP_045994_1985_ESP_046060_1985/DTEEC_045994_1985_046060_1985_U01.tif',
        'pictures': [STEREO + 'ESP_045994_1985_ESP_046060_1985/ESP_045994_1985_RED_A_01_ORTHO.tif'],
        'full': None,  # its orthophoto holds the full 25 cm
        'scale': (0.0002267694487077, 0.0519947235533183), 'stretch': 1.0, 'contrast': 1.9,
        'wide': (0.075, 0.26), 'calm': 1.0,
        'ctx': [ctx('J03_045994_1986_XN_18N282W__J03_046060_1986_XN_18N282W'),
                ctx('K14_058996_1985_XN_18N282W__K14_058930_1986_XN_18N282W'),
                ctx('J10_048842_1986_XN_18N282W__J11_048908_1986_XN_18N282W')],
    },
    # The spot where InSight landed.
    'elysium': {
        'lat': 4.5024, 'lon': 135.6234, 'time': '2014-05-30T23:02:57',
        'heights': STEREO + 'ESP_037262_1845_ESP_036761_1845/DTEEC_037262_1845_036761_1845_U01.tif',
        'pictures': [STEREO + 'ESP_037262_1845_ESP_036761_1845/ESP_036761_1845_RED_A_01_ORTHO.tif',
                     STEREO + 'ESP_037262_1845_ESP_036761_1845/ESP_037262_1845_RED_A_01_ORTHO.tif'],
        'full': SINGLE + 'ESP_036761_1845_RED/ESP_036761_1845_RED.tif',
        'scale': (0.0001722036156787, 0.1022103113799713), 'stretch': 1.0, 'contrast': 1.75,
        'wide': (0.15, 0.29), 'calm': 1.0,
        'ctx': [ctx('F02_036761_1828_XN_02N224W__F04_037262_1841_XN_04N224W'),
                ctx('N06_064664_1859_XN_05N224W__N13_067632_1860_XI_06N224W', '-DRG.tif', '-DEM-geoid-adj.tif')],
    },
    # "Eroded scallops with layers": a flat place between hollows left by vanished ice.
    'utopia': {
        'lat': 46.02, 'lon': 92.1, 'time': '2007-02-02T12:12:43',
        'heights': STEREO + 'PSP_001938_2265_PSP_002439_2265/DTEEC_001938_2265_002439_2265_U01.tif',
        'pictures': [STEREO + 'PSP_001938_2265_PSP_002439_2265/PSP_002439_2265_RED_A_01_ORTHO.tif'],
        'full': SINGLE + 'PSP_002439_2265_RED/PSP_002439_2265_RED.tif',
        # This orthophoto was drawn on a slightly larger sphere than its label says: 8 km off otherwise.
        'scale': (0.0000943816979258, 0.0705568797682102), 'stretch': 1.002965, 'contrast': 3.0,
        'wide': (0.13, 0.27), 'calm': 0.62,
        'ctx': [ctx('P02_001938_2263_XI_46N267W__P04_002439_2263_XI_46N267W'),
                ctx('P20_008834_2262_XN_46N268W__P22_009480_2262_XN_46N268W'),
                ctx('P20_008913_2253_XN_45N267W__P20_008979_2253_XN_45N267W')],
    },
}


# ---------- reading parts of very large pictures over the network ----------

def fetch(url, start, end):
    """Bytes start..end of a file, from DIR if they were read before."""
    path = os.path.join(WORK, hashlib.sha1(f'{url}|{start}|{end}'.encode()).hexdigest())
    if os.path.exists(path):
        with open(path, 'rb') as f:
            return f.read()
    for attempt in range(5):
        try:
            request = urllib.request.Request(url, headers={'Range': f'bytes={start}-{end - 1}', 'User-Agent': 'Mozilla/5.0'})
            data = urllib.request.urlopen(request, timeout=60).read()
            break
        except OSError:
            if attempt == 4:
                raise
            time.sleep(1 + attempt)
    temporary = f'{path}.{os.getpid()}.{start % 997}'
    with open(temporary, 'wb') as f:
        f.write(data)
    os.replace(temporary, path)
    return data


TYPES = {1: 'B', 2: 's', 3: 'H', 4: 'I', 5: 'II', 6: 'b', 8: 'h', 9: 'i', 11: 'f', 12: 'd', 13: 'I', 16: 'Q', 17: 'q', 18: 'Q'}
NUMBERS = {(8, 1): 'u1', (16, 1): 'u2', (16, 2): 'i2', (32, 3): 'f4', (32, 1): 'u4', (32, 2): 'i4'}


class Picture:
    """A GeoTIFF on a server. Only the tiles or rows that are asked for are read."""

    def __init__(self, url):
        self.url = url
        self.head = fetch(url, 0, 65536)
        self.order = '<' if self.head[:2] == b'II' else '>'
        self.big = struct.unpack(self.order + 'H', self.head[2:4])[0] == 43
        offset = struct.unpack(self.order + ('Q' if self.big else 'I'), self.head[8:16] if self.big else self.head[4:8])[0]
        self.levels = []
        while offset:
            n, = struct.unpack(self.order + ('Q' if self.big else 'H'), self.at(offset, 8 if self.big else 2))
            size = 20 if self.big else 12
            raw = self.at(offset + (8 if self.big else 2), n * size + (8 if self.big else 4))
            tags = {}
            for i in range(n):
                q = raw[i * size:(i + 1) * size]
                tag, kind = struct.unpack(self.order + 'HH', q[:4])
                count = struct.unpack(self.order + ('Q' if self.big else 'I'), q[4:12] if self.big else q[4:8])[0]
                tags[tag] = (kind, count, q[12:] if self.big else q[8:])
            if not (self.value(tags, 254) or [0])[0] & 4:  # skip transparency masks
                self.levels.append(tags)
            offset = struct.unpack(self.order + ('Q' if self.big else 'I'), raw[n * size:])[0]
        first = self.levels[0]
        self.width, self.height = self.value(first, 256)[0], self.value(first, 257)[0]
        scale, tie, matrix = self.value(first, 33550), self.value(first, 33922), self.value(first, 34264)
        if scale:
            self.place = (tie[3] - tie[0] * scale[0], scale[0], tie[4] + tie[1] * scale[1], -scale[1])
        else:
            self.place = (matrix[3], matrix[0], matrix[7], matrix[5])
        empty = self.value(first, 42113)
        self.empty = float(empty.split(b'\0')[0]) if empty else None
        self.tables = {}

    def at(self, a, n):
        return self.head[a:a + n] if a + n <= len(self.head) else fetch(self.url, a, a + n)

    def value(self, tags, tag):
        if tag not in tags:
            return None
        kind, count, q = tags[tag]
        f = TYPES.get(kind, 'B')
        size = count if kind == 2 else struct.calcsize('<' + f) * count
        b = q[:size] if size <= len(q) else self.at(struct.unpack(self.order + ('Q' if self.big else 'I'), q)[0], size)
        return bytes(b) if kind == 2 else list(struct.unpack(self.order + f * count, b))

    def sizes(self):
        return [(self.value(d, 256)[0], self.value(d, 257)[0]) for d in self.levels]

    def table(self, level):
        d = self.levels[level]
        if level not in self.tables:
            self.tables[level] = (self.value(d, 324) or self.value(d, 273), self.value(d, 325) or self.value(d, 279))
        return self.tables[level]

    def layout(self, level):
        d = self.levels[level]
        one = lambda tag, default: (self.value(d, tag) or [default])[0]
        return {'bands': one(277, 1), 'type': np.dtype(self.order + NUMBERS[(one(258, 8), one(339, 1))]), 'format': one(339, 1), 'packing': one(259, 1), 'predictor': one(317, 1), 'planes': one(284, 1) == 2}

    @property
    def tiled(self):
        return self.value(self.levels[0], 322) is not None

    def tiles(self, level, x0, y0, x1, y1):
        """A window of a tiled, single-band picture; `empty` where it has no data."""
        d = self.levels[level]
        width, height = self.sizes()[level]
        tw, th = self.value(d, 322)[0], self.value(d, 323)[0]
        form = self.layout(level)
        offsets, lengths = self.table(level)
        across = (width + tw - 1) // tw
        out = np.full((y1 - y0, x1 - x0), self.empty if self.empty is not None else 0, np.float32)

        def one(place):
            tx, ty = place
            i = ty * across + tx
            if not lengths[i]:
                return
            tile = unpack(fetch(self.url, offsets[i], offsets[i] + lengths[i]), tw, th, form, self.order)
            a0, a1, b0, b1 = max(x0, tx * tw), min(x1, tx * tw + tw, width), max(y0, ty * th), min(y1, ty * th + th, height)
            if a1 > a0 and b1 > b0:
                out[b0 - y0:b1 - y0, a0 - x0:a1 - x0] = tile[b0 - ty * th:b1 - ty * th, a0 - tx * tw:a1 - tx * tw]

        places = [(tx, ty) for ty in range(max(0, y0 // th), min((height + th - 1) // th, (y1 - 1) // th + 1)) for tx in range(max(0, x0 // tw), min(across, (x1 - 1) // tw + 1))]
        with ThreadPoolExecutor(16) as pool:
            list(pool.map(one, places))
        return out

    def rows(self, x0, y0, x1, y1, step, band):
        """A window of a picture stored row by row: one row out of every `step`."""
        form = self.layout(0)
        offsets, _ = self.table(0)
        size = form['type'].itemsize
        skip = 1 if form['planes'] else form['bands']

        def one(y):
            start = offsets[y + (band * self.height if form['planes'] else 0)]
            row = np.frombuffer(fetch(self.url, start + x0 * skip * size, start + x1 * skip * size), form['type'])
            return row.reshape(-1, skip)[:, 0 if form['planes'] else band].astype(np.float32)

        with ThreadPoolExecutor(48) as pool:
            return np.stack(list(pool.map(one, range(y0 + (step - 1) // 2, y1, step))))


def unpack(raw, width, height, form, order):
    """One tile. LZW is left to libtiff: the tile is handed to Pillow as a tiny TIFF of its own."""
    kind = form['type']
    if form['packing'] == 5:
        tags = [(256, 4, width), (257, 4, height), (258, 3, kind.itemsize * 8), (259, 3, 5), (262, 3, 1), (273, 4, 0), (277, 3, 1), (278, 4, height), (279, 4, len(raw)), (317, 3, form['predictor']), (339, 3, form['format'])]
        start = 8 + 2 + 12 * len(tags) + 4
        body = b''.join(struct.pack(order + 'HHI', tag, t, 1) + (struct.pack(order + 'HH', v, 0) if t == 3 else struct.pack(order + 'I', start if tag == 273 else v)) for tag, t, v in tags)
        tiny = (b'II*\0' if order == '<' else b'MM\0*') + struct.pack(order + 'IH', 8, len(tags)) + body + b'\0\0\0\0' + raw
        return np.asarray(Image.open(io.BytesIO(tiny))).astype(np.float32)
    data = zlib.decompress(raw) if form['packing'] in (8, 32946) else raw
    if form['predictor'] == 3:
        parts = np.cumsum(np.frombuffer(data, np.uint8).reshape(height, -1), axis=1, dtype=np.uint8).reshape(height, kind.itemsize, width)
        return np.ascontiguousarray(parts.transpose(0, 2, 1)).view('>f4').reshape(height, width).astype(np.float32)
    if form['predictor'] == 2:  # differences between the raw bits of neighbours, for fractions too
        bits = np.dtype(f'u{kind.itemsize}')
        steps = np.frombuffer(data, bits.newbyteorder(order)).reshape(height, width).astype(bits)
        return np.cumsum(steps, axis=1, dtype=bits).view(kind.newbyteorder('=')).astype(np.float32)
    return np.frombuffer(data, kind).reshape(height, width).astype(np.float32)


opened = {}


def picture(url):
    if url not in opened:
        opened[url] = Picture(url)
    return opened[url]


# ---------- maps ----------

def grid(span, n, east=0.0, south=0.0):
    a = (np.arange(n) + 0.5) / n * span - span / 2
    return np.meshgrid(a + east, a + south)


def where(site, x, z):
    """Latitude and longitude (radians) x metres east and z metres south, measured along the ground."""
    r = np.hypot(x, z) + 1e-9
    c = r / RADIUS
    f = math.radians(site['lat'])
    lat = np.arcsin(np.clip(np.cos(c) * math.sin(f) - z * np.sin(c) * math.cos(f) / r, -1, 1))
    return lat, math.radians(site['lon']) + np.arctan2(x * np.sin(c), r * math.cos(f) * np.cos(c) + z * math.sin(f) * np.sin(c))


def lookup(a, m, px, py):
    v = nd.map_coordinates(np.where(m, a, 0).astype(np.float32), [py, px], order=1, mode='constant', cval=0)
    w = nd.map_coordinates(m.astype(np.float32), [py, px], order=1, mode='constant', cval=0)
    return np.where(w > 0.5, v / np.maximum(w, 1e-6), 0), w > 0.5


def sample(url, place, detail, stretch=1.0, band=0):
    """A map at the given places, blurred to `detail` metres. Returns values and where they exist."""
    lat, lon = place
    source = picture(url)
    x, y = RADIUS * lon, RADIUS * lat / stretch
    east, dx, north, dy = source.place
    if source.tiled:
        sizes = source.sizes()
        level = 0
        while level + 1 < len(sizes) and abs(dx) * source.width / sizes[level + 1][0] <= detail * 1.05:
            level += 1
        width, height = sizes[level]
        fx, fy = source.width / width, source.height / height
        px, py = (x - east) / (dx * fx) - 0.5, (y - north) / (dy * fy) - 0.5
        x0, x1 = max(int(px.min()) - 2, -2), min(int(px.max()) + 4, width + 2)
        y0, y1 = max(int(py.min()) - 2, -2), min(int(py.max()) + 4, height + 2)
        if x1 <= x0 or y1 <= y0:
            return np.zeros(lat.shape, np.float32), np.zeros(lat.shape, bool)
        a = source.tiles(level, x0, y0, x1, y1)
        none = source.empty
        m = np.isfinite(a) & ((a > -30000) if none is None or none < -1000 else (a != none))
        pixel = abs(dx) * fx
    else:
        unit = 1 if abs(east) > 1000 else math.pi / 180 * RADIUS
        east, dx, north, dy = (v * unit for v in source.place)
        if url == THEMIS:
            east = 0.0  # this mosaic starts at 0 degrees east, whatever its label says
        px, py = (x - east) / dx - 0.5, (y - north) / dy - 0.5
        step = max(1, int(detail / abs(dy)))
        x0, x1, y0, y1 = int(px.min()) - 2, int(px.max()) + 4, int(py.min()) - 2, int(py.max()) + 4
        a = source.rows(x0, y0, x1, y1, step, band)
        m = a != (source.empty if source.empty is not None else -99999)
        pixel = abs(dx)
        if step > 1:
            k = a.shape[1] // step
            a = a[:, :k * step].reshape(a.shape[0], k, step).mean(2)
            m = m[:, :k * step].reshape(m.shape[0], k, step).all(2)
            px, py = (px - x0 - (step - 1) / 2) / step + x0, (py - y0 - (step - 1) / 2) / step + y0
            pixel *= step
    if detail / pixel > 1.4:
        s = detail / pixel * 0.42
        w = nd.gaussian_filter(m.astype(np.float32), s)
        a = nd.gaussian_filter(np.where(m, a, 0), s) / np.maximum(w, 1e-4)
    return lookup(a, m, px - x0, py - y0)


def blur(a, s):
    """Gaussian blur. Wide ones are done on a reduced picture: the same result in a fraction of the time."""
    k = int(s / 5)
    a = a.astype(np.float32)
    if k < 2:
        return nd.gaussian_filter(a, s)
    n = a.shape[0]
    m = round(n / k)
    small = nd.gaussian_filter(np.asarray(Image.fromarray(a).resize((m, m), Image.BOX)), math.sqrt((s * m / n) ** 2 - 0.25))
    return np.asarray(Image.fromarray(small).resize((n, n), Image.BILINEAR))


def feather(m, width):
    """1 inside the area, easing to 0 over its outer `width` pixels."""
    t = np.clip(nd.distance_transform_edt(np.pad(m, 1))[1:-1, 1:-1] / width, 0, 1)
    return t * t * (3 - 2 * t)


def low(a, m, s):
    w = blur(m, s)
    return blur(np.where(m, a, 0), s) / np.maximum(w, 1e-4)


def sun(utc, lat, lon):
    """Bearing and height of the Sun and the local solar time (Allison & McEwen 2000, as in NASA's Mars24)."""
    s, c = lambda d: math.sin(math.radians(d)), lambda d: math.cos(math.radians(d))
    t = datetime.datetime.fromisoformat(utc)
    leap = 69.184 if t.year >= 2017 else 67.184 if t.year >= 2012 else 65.184
    day = 2440587.5 + (t - datetime.datetime(1970, 1, 1)).total_seconds() / 86400 + leap / 86400
    d = day - 2451545.0
    m = 19.3871 + 0.52402073 * d
    waves = [(0.0071, 2.2353, 49.409), (0.0057, 2.7543, 168.173), (0.0039, 1.1177, 191.837), (0.0037, 15.7866, 21.736), (0.0021, 2.1354, 15.704), (0.0020, 2.4694, 95.528), (0.0018, 32.8493, 49.095)]
    nu = (10.691 + 3e-7 * d) * s(m) + 0.623 * s(2 * m) + 0.05 * s(3 * m) + 0.005 * s(4 * m) + 0.0005 * s(5 * m) + sum(a * c(360 / 365.25 * d / p + q) for a, p, q in waves)
    season = (270.3871 + 0.524038496 * d + nu) % 360
    offset = 2.861 * s(2 * season) - 0.071 * s(4 * season) + 0.002 * s(6 * season) - nu
    clock = ((24 * ((day - 2451549.5) / 1.0274912517 + 44796 - 0.0009626)) % 24 + lon / 15 + offset / 15) % 24
    tilt = math.degrees(math.asin(0.42565 * s(season))) + 0.25 * s(season)
    hour = (clock - 12) * 15
    height = math.degrees(math.asin(s(tilt) * s(lat) + c(tilt) * c(lat) * c(hour)))
    bearing = math.degrees(math.atan2(-s(hour), math.tan(math.radians(tilt)) * c(lat) - s(lat) * c(hour))) % 360
    return {'bearing': round(bearing, 1), 'elevation': round(height, 1), 'time': f'{int(clock)}:{int(clock % 1 * 60):02d}'}


# ---------- pictures ----------

def shift_between(a, b):
    """How far picture b lies from picture a, in pixels (phase correlation), and how sure that is."""
    def even(v):
        v = v - blur(v, 10)
        return v / (np.sqrt(blur(v * v, 40)) + 1e-3)
    n = a.shape[0]
    window = np.outer(np.hanning(n), np.hanning(n))
    f = np.fft.fft2(even(a) * window) * np.conj(np.fft.fft2(even(b) * window))
    f /= np.abs(f) + 1e-9
    q = np.fft.fftfreq(n)
    f *= np.exp(-(q[:, None] ** 2 + q[None] ** 2) / (2 * 0.12 ** 2))
    c = np.fft.ifft2(f).real
    y, x = np.unravel_index(c.argmax(), c.shape)
    between = lambda l, m, r: 0 if l - 2 * m + r == 0 else 0.5 * (l - r) / (l - 2 * m + r)
    wrap = lambda v: (v + n // 2) % n - n // 2
    return wrap(y) + between(c[y - 1, x], c[y, x], c[(y + 1) % n, x]), wrap(x) + between(c[y, x - 1], c[y, x], c[y, (x + 1) % n]), c.max() / c.std()


def finest(site, overview, covered):
    """HiRISE at full size for the innermost square, laid exactly over the 2.5 m picture."""
    x, z = grid(SPANS[0], PIXELS[0])
    if not site['full']:
        a, m = sample(site['pictures'][0], where(site, x, z), SPANS[0] / PIXELS[0], site['stretch'])
        return a, m & (a > 0)
    n = 1536
    xx, zz = grid(n * 2.5, n)
    a, _ = sample(site['full'], where(site, xx, zz), 2.5)
    k = (PIXELS[1] - n) // 2
    south, east, sure = shift_between(np.where(covered, overview, 0)[k:k + n, k:k + n], a)
    c = slice(n // 2 - 192, n // 2 + 192)
    ds, de, sure2 = shift_between(overview[k:k + n, k:k + n][c, c], nd.shift(a, (south, east), order=1)[c, c])
    if sure2 > 12:
        south, east = south + ds, east + de
    print(f'  full-size picture moved {east * 2.5:.1f} m east, {south * 2.5:.1f} m south (peak {sure:.0f} sigma)')
    return sample(site['full'], where(site, x - east * 2.5, z - south * 2.5), 0.3125)


def wide_picture(site, span, n, detail, east=0.0, south=0.0):
    """Brightness from Viking, detail from THEMIS: a thermal picture, but its slopes face the same Sun."""
    x, z = grid(span, n, east, south)
    place = where(site, x, z)
    pixel = span / n
    viking = np.stack([sample(VIKING, place, max(pixel, 232), band=b)[0] for b in range(3)], -1)
    thermal, _ = sample(THEMIS, place, detail)
    light = viking[..., 0] * 0.55 + viking[..., 1] * 0.3 + viking[..., 2] * 0.15
    t = np.where(thermal > 0, thermal, 125.0)
    s = 2600 / pixel
    d = t - blur(t, s)
    d = np.clip(d / (np.sqrt(blur(d * d, s * 2)) + 4), -3, 3)
    broad = blur(light, 700 / pixel)
    fine = light - broad
    strength = np.sqrt(blur(fine * fine, s * 2))
    return (broad + 0.55 * fine + 0.8 * np.clip(strength, 1.5, 12) * d).astype(np.float32)


def tie(source, reference, m, fine, broad):
    """Gives a picture the contrast of another at the sizes both can show, and its large-scale brightness."""
    inner = nd.binary_erosion(m, iterations=max(2, int(fine * 2)))
    band = lambda q: (low(q, m, fine) - low(q, m, broad))[inner]
    k = band(reference).std() / max(band(source).std(), 1e-9)
    a = ((source - source[m].mean()) * k + reference[m].mean()).astype(np.float32)
    return a + (low(reference, m, broad) - low(a, m, broad))


def inside(coarse, ck, n, fk, spans=SPANS):
    """The part of a coarse square that a finer one covers, on the finer one's grid."""
    r = spans[fk] / spans[ck]
    size = coarse.shape[0]
    a = (np.arange(n) + 0.5) / n * r * size + (size - r * size) / 2 - 0.5
    y, x = np.meshgrid(a, a, indexing='ij')
    return nd.map_coordinates(coarse, [y, x], order=1, mode='nearest').astype(np.float32)


def shrink(a, n):
    return np.asarray(Image.fromarray(a.astype(np.float32)).resize((n, n), Image.BOX))


def laid_on(fine, fk, ck, m=None):
    """A finer picture reduced onto the grid of a coarser one: values, and where they are."""
    size = PIXELS[ck]
    n = int(SPANS[fk] / (SPANS[ck] / size))
    w = np.ones((n, n), np.float32) if m is None else shrink(m, n)
    a = shrink(fine if m is None else np.where(m, fine, 0), n) / np.maximum(w, 1e-3)
    values, there = np.zeros((size, size), np.float32), np.zeros((size, size), bool)
    c = (size - n) // 2
    values[c:c + n, c:c + n] = a
    there[c:c + n, c:c + n] = w > 0.95
    return values, there


def follow(coarse, fine, m, s):
    """Shifts a coarse picture so that its brightness agrees with the finer one, fading outward."""
    w = blur(m, s)
    return coarse + blur(np.where(m, fine - coarse, 0), s) / (w + 0.03)


def join(coarse, fine, m, reach, edge, limits):
    """Lays a finer picture into a coarser one: contrast, brightness and a soft edge."""
    inner = nd.binary_erosion(m, iterations=4)
    detail = lambda q: (low(q, m, 2) - low(q, m, 24))[inner].std()
    k = float(np.clip(detail(fine) / detail(coarse), *limits))
    broad = blur(coarse, 40)
    coarse = follow(broad + (coarse - broad) * k, fine, m, reach)
    w = feather(m, edge)
    return coarse * (1 - w) + fine * w


def pictures(name, site):
    ground = [None] * 6
    shade = math.sin(math.radians(sun(site['time'], site['lat'], site['lon'])['elevation']))

    # The two wide squares.
    x, z = grid(SPANS[4], PIXELS[4])
    place = where(site, x, z)
    base = wide_picture(site, SPANS[4], PIXELS[4], 96)
    wide = base.copy()
    for url, _ in reversed(site['ctx']):
        a, m = sample(url, place, 96)
        m = nd.binary_erosion(m, iterations=2)
        a = tie_loose(np.clip(a, *np.percentile(a[m], [0.05, 99.95])), base, m)
        w = feather(m, 26)
        wide = wide * (1 - w) + np.where(m, a, 0) * w
    widest = wide_picture(site, SPANS[5], PIXELS[5], 200, *BACK)
    lo, hi = np.percentile(widest, [2, 98])
    t0, t1 = site['wide']
    scaled = lambda v: np.clip(t0 + (v - lo) * (t1 - t0) / (hi - lo), 0.04, 0.5).astype(np.float32)
    ground[4], ground[5] = scaled(wide), scaled(widest)
    ground[5] = ground[5].mean() + (ground[5] - ground[5].mean()) * site['calm']

    # HiRISE: calibrated reflectance, contrast restored.
    x, z = grid(SPANS[1], PIXELS[1])
    place = where(site, x, z)
    raw, m = sample(site['pictures'][0], place, SPANS[1] / PIXELS[1], site['stretch'])
    m &= raw > 0
    overview, covered = raw, m
    a = (raw * site['scale'][0] + site['scale'][1]) / shade
    mean = float(a[m].mean())
    a = mean + (a - mean) * site['contrast']
    m = nd.binary_erosion(m, iterations=3)
    for url in site['pictures'][1:]:  # the other half of the pair fills the rest
        b, m2 = sample(url, place, SPANS[1] / PIXELS[1], site['stretch'])
        m2 = nd.binary_erosion(m2 & (b > 0), iterations=3)
        both = m & m2
        band = lambda q: (low(q, both, 3) - low(q, both, 60))[both].std()
        b = (b - low(b, m2, 60)) * band(a) / band(b) + low(a, m, 160)
        w = feather(m, 20)
        a = np.where(m, a, 0) * w + b * (1 - w)
        m = m | m2
    print(f'  reflectance at 700 nm {mean:.3f}, HiRISE covers {m.mean() * 100:.0f} % of 5 km')

    # CTX: 16 m, then 6 m per pixel closer in.
    ground[3] = inside(ground[4], 4, PIXELS[3], 3)
    x, z = grid(SPANS[3], PIXELS[3])
    place = where(site, x, z)
    for url, _ in reversed(site['ctx']):
        c, mc = sample(url, place, 16)
        mc = nd.binary_erosion(mc, iterations=4)
        if mc.mean() < 0.02:
            continue
        c = tie(np.clip(c, *np.percentile(c[mc], [0.02, 99.98])), ground[3], mc, 12, 70)
        broad = low(c, mc, 70)
        c = broad + (c - broad) * 1.2
        w = feather(mc, 70)
        ground[3] = ground[3] * (1 - w) + np.where(mc, c, 0) * w
    ground[3] = join(ground[3], *laid_on(a, 1, 3, m), 45, 14, (0.5, 2.5))
    ground[2] = inside(ground[3], 3, PIXELS[2], 2)
    x, z = grid(SPANS[2], PIXELS[2])
    place = where(site, x, z)
    for url, _ in reversed(site['ctx']):
        c, mc = sample(url, place, 6)
        mc = nd.binary_erosion(mc, iterations=6)
        if mc.mean() < 0.02:
            continue
        c = tie(np.clip(c, *np.percentile(c[mc], [0.02, 99.98])), ground[2], mc, 5, 60)
        w = feather(mc, 90)
        ground[2] = ground[2] * (1 - w) + np.where(mc, c, 0) * w
    ground[2] = join(ground[2], *laid_on(a, 1, 2, m), 90, 36, (0.6, 1.6))
    ground[4] = join(ground[4], *laid_on(ground[3], 3, 4), 70, 34, (0.5, 1.6))

    # The widest square takes over what the one before it shows.
    x, z = grid(SPANS[5], PIXELS[5], *BACK)
    m5 = (abs(x) < SPANS[4] / 2 * 0.985) & (abs(z) < SPANS[4] / 2 * 0.985)
    part = nd.map_coordinates(nd.gaussian_filter(ground[4], 1.1), [(z / SPANS[4] + 0.5) * PIXELS[4] - 0.5, (x / SPANS[4] + 0.5) * PIXELS[4] - 0.5], order=1, mode='nearest')
    w = feather(m5, 60)
    ground[5] = follow(ground[5], part, m5, 70) * (1 - w) + part * w

    w = feather(m, 40)
    ground[1] = inside(ground[2], 2, PIXELS[1], 1) * (1 - w) + np.where(m, a, 0) * w
    full, m0 = finest(site, overview, covered)
    ground[0] = tie(full, inside(ground[1], 1, PIXELS[0], 0), m0, 9, 90)

    ranges = []
    for i, b in enumerate(ground):
        b = np.maximum(b, 0.012)
        lo, hi = np.percentile(b, [0.02, 99.98])
        lo, hi = max(0.012, lo - 0.004), hi + 0.004
        im = Image.fromarray((np.clip((b - lo) / (hi - lo), 0, 1) * 255 + 0.5).astype(np.uint8))
        path = os.path.join(OUT, f'{name}-photo-{i}')
        im.save(path + '-2k.webp', quality=QUALITY[i], method=5)
        im.resize((im.size[0] // 2,) * 2, Image.LANCZOS).save(path + '-1k.webp', quality=66, method=5)
        ranges.append([round(float(lo), 4), round(float(hi), 4)])
        print(f'  photo {i}: {SPANS[i] / 1000:g} km, {os.path.getsize(path + "-2k.webp") // 1024} KB')
    return ranges, full, m0


def tie_loose(source, reference, m):
    """The same for the wide mosaic, where contrast is compared over a broader band."""
    inner = nd.binary_erosion(m, iterations=6)
    band = lambda q: (low(q, m, 3) - low(q, m, 60))[inner]
    a = (source - source[m].mean()) * band(reference).std() / max(band(source).std(), 1e-9) + reference[m].mean()
    return a + (low(reference, m, 30) - low(a, m, 30))


# ---------- heights ----------

def settle(base, h, m, edge):
    """Lays a finer relief over a coarser one: removes its offset, keeps its shape, eases the edge."""
    if m.mean() < 0.01:
        return base
    m = nd.binary_erosion(m, iterations=2)
    w = feather(m, edge)
    return base * (1 - w) + np.where(m, h + np.median((base - h)[m]), 0) * w


def give(coarse, ck, fine, fk):
    """The coarse relief takes over the finer one where that exists, so that they meet without a step."""
    size = coarse.shape[0]
    n = int(HEIGHT_SPANS[fk] / HEIGHT_SPANS[ck] * size)
    k = (size - n) // 2
    w = feather(np.pad(np.ones((n - 2, n - 2), bool), 1), max(2, n // 7))
    out = coarse.copy()
    out[k:k + n, k:k + n] = out[k:k + n, k:k + n] * (1 - w) + shrink(fine, n) * w
    return out


def pack(v):
    """Whole numbers as differences from what their neighbours suggest (MED predictor), then gzip."""
    v = v.astype(np.int64)
    p = np.pad(v, ((1, 0), (1, 0)))
    left, above, corner = p[1:, :-1], p[:-1, 1:], p[:-1, :-1]
    guess = np.where(corner >= np.maximum(left, above), np.minimum(left, above), np.where(corner <= np.minimum(left, above), np.maximum(left, above), left + above - corner))
    guess[0, 1:], guess[1:, 0], guess[0, 0] = v[0, :-1], v[:-1, 0], 0
    d = v - guess
    z = np.where(d >= 0, 2 * d, -2 * d - 1).astype(np.uint16)
    return gzip.compress(np.concatenate([(z & 255).astype(np.uint8).ravel(), (z >> 8).astype(np.uint8).ravel()]).tobytes(), 9, mtime=0)


def heights(name, site):
    def relief(url, level, n, detail, east=0.0, south=0.0):
        a, m = sample(url, where(site, *grid(HEIGHT_SPANS[level], n, east, south)), detail)
        return a.astype(np.float64), m
    h3 = nd.gaussian_filter(relief(HRSC_MOLA, 3, 1024, 200)[0], 0.8)
    h4 = nd.gaussian_filter(relief(HRSC_MOLA, 4, 1024, 768, *BACK)[0], 0.7)
    h2 = inside(h3, 3, 512, 2, HEIGHT_SPANS).astype(np.float64)
    for _, url in reversed(site['ctx']):
        h2 = settle(h2, *relief(url, 2, 512, 64), 20)
    h1 = inside(h2, 2, 1024, 1, HEIGHT_SPANS).astype(np.float64)
    h1 = settle(h1, *relief(site['ctx'][0][1], 1, 1024, 20), 40)
    a, m = relief(site['heights'], 1, 1024, 5)
    h1 = settle(h1, nd.gaussian_filter(a, 0.6), m, 30)
    h2 = give(h2, 2, h1, 1)
    h3 = give(h3, 3, h2, 2)
    r = inside(h1, 1, 512, 0, HEIGHT_SPANS).astype(np.float64)
    a, m = relief(site['heights'], 0, 512, 1.25)
    h0 = nd.gaussian_filter(np.where(m, a, r), 0.5)
    w = feather(np.pad(np.ones((510, 510), bool), 1), 40)
    h0 = r * (1 - w) + (h0 + np.median(r - h0)) * w
    zero = float(h0[251:261, 251:261].mean())
    table = []
    for i, (h, step) in enumerate(zip([h0, h1, h2, h3, h4], HEIGHT_STEPS)):
        h = h - zero
        if i == 4:
            h = h.reshape(512, 2, 512, 2).mean((1, 3))
        lo = math.floor(h.min())
        q = np.round((h - lo) / step).astype(np.int64)
        assert q.max() < 65536
        data = pack(q)
        with open(os.path.join(OUT, f'{name}-height-{i}.bin'), 'wb') as f:
            f.write(data)
        table.append([lo, step, h.shape[0]])
        print(f'  height {i}: {HEIGHT_SPANS[i] / 1000:g} km, {h.min():.0f} to {h.max():.0f} m, {len(data) // 1024} KB')
    return round(zero, 1), table


# ---------- rocks ----------

def rocks(name, site, photo):
    """Rocks HiRISE can see: a bright, sunlit side with a shadow right behind it, along the line of the Sun."""
    a = photo.astype(np.float32)
    pixel = SPANS[0] / PIXELS[0]
    bearing = math.radians(sun(site['time'], site['lat'], site['lon'])['bearing'])
    ux, uz = -math.sin(bearing), math.cos(bearing)  # away from the Sun
    a = a - blur(a, 14)
    a /= np.sqrt(blur(a * a, 60))
    best, size = np.zeros_like(a), np.zeros_like(a)
    for width in (0.8, 1.05, 1.4, 1.85, 2.45):
        blob = nd.gaussian_filter(a, width / pixel * 0.42 * 0.62)
        k = width / pixel * 0.62
        dark = nd.shift(blob, (-uz * k * 1.25, -ux * k * 1.25), order=1)
        beside = 0.5 * (nd.shift(blob, (ux * k * 1.2, -uz * k * 1.2), order=1) + nd.shift(blob, (-ux * k * 1.2, uz * k * 1.2), order=1))
        f = np.minimum(blob - np.maximum(beside, 0) * 0.6, -dark) * (1 + 0.25 * math.log(width))
        better = f > best
        best, size = np.where(better, f, best), np.where(better, width, size)
    if name == 'jezero':  # the crests of the ripples throw shadows too; they are long, rocks are not
        gx, gy = nd.gaussian_filter(a, 2, order=(0, 1)), nd.gaussian_filter(a, 2, order=(1, 0))
        xx, yy, xy = (nd.gaussian_filter(v, 9) for v in (gx * gx, gy * gy, gx * gy))
        lined = np.sqrt((xx - yy) ** 2 + 4 * xy ** 2) / (xx + yy + 1e-6)
        best = np.where((lined > 0.42) | (size > 2), 0, best)
    ys, xs = np.where((best == nd.maximum_filter(best, 9)) & (best > 1.15))
    order = np.argsort(-best[ys, xs], kind='stable')
    ys, xs = ys[order], xs[order]
    x, z, d = (xs + 0.5) * pixel - 320, (ys + 0.5) * pixel - 320, size[ys, xs]
    keep = (abs(x) < 315) & (abs(z) < 315)
    x, z, d = x[keep][:1400], z[keep][:1400], d[keep][:1400]
    np.stack([np.round(x * 50), np.round(z * 50), np.round(d * 1000)], 1).astype('<i2').tofile(os.path.join(OUT, f'{name}-rocks.bin'))
    print(f'  {len(x)} boulders')


def build(name):
    site = SITES[name]
    print(name, flush=True)
    elevation, table = heights(name, site)
    ranges, full, _ = pictures(name, site)
    rocks(name, site, full)
    numbers = {'elevation': elevation, 'sun': sun(site['time'], site['lat'], site['lon']), 'photo': ranges, 'height': table}
    print('  for marsSites.ts:', re.sub(r'"(\w+)":', r'\1:', json.dumps(numbers)))


if __name__ == '__main__':
    options = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    options.add_argument('sites', nargs='*', default=[], choices=[[], *SITES], help='default: all three')
    options.add_argument('--out', default=OUT, help='where the maps are written')
    options.add_argument('--work', default=os.path.join(tempfile.gettempdir(), 'mars-2100-maps'), help='where downloaded parts are kept')
    chosen = options.parse_args()
    WORK, OUT = chosen.work, chosen.out
    os.makedirs(WORK, exist_ok=True)
    os.makedirs(OUT, exist_ok=True)
    for site_name in chosen.sites or SITES:
        build(site_name)
