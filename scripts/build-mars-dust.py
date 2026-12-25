#!/usr/bin/env python3
"""Works out how Martian dust scatters light and prints the table in src/scene/marsDust.ts.

    python3 scripts/build-mars-dust.py

Needs Python 3.9+, numpy and scipy. No network access and no data files.

Mie theory for spheres (Bohren & Huffman 1983) over a log-normal mix of grain sizes with an
effective radius of 1.4 micrometres and an effective variance of 0.35 (the large mode used by
Schneegans et al. 2024, after Shaposhnikov et al. 2018). The real refractive index is 1.5; the
imaginary part, which sets how much the grains absorb, is solved for each colour so that the
single-scattering albedo matches the one that paper gives for feldspar with 3 % hematite.

Real grains are no spheres. Spheres send too little light sideways and too much straight back, in
coloured rings (a glory) that nobody has seen on Mars. So from about 70 degrees on the table follows
the curve that Curiosity's cameras measured at 650 nm: Chen-Chen, Perez-Hoyos and Sanchez-Lavega,
Icarus 330 (2019), two Henyey-Greenstein functions with g1 = 0.889, g2 = 0.094, alpha = 0.743.
"""

import numpy as np
from scipy.optimize import brentq

R_EFF, V_EFF = 1.4, 0.35
WAVELENGTHS = (0.680, 0.550, 0.440)  # micrometres: red, green, blue
ALBEDO = (0.960, 0.829, 0.692)
INDEX = 1.5
G1, G2, ALPHA = 0.889, 0.094, 0.743  # measured on Mars
theta = np.pi * (np.arange(128) / 127) ** 2
mu = np.cos(theta)


def mie(x, m):
    """Scattering and extinction efficiency and the intensity by angle of one sphere."""
    terms = int(x + 4 * x ** (1 / 3) + 4)
    size = int(max(terms, abs(x * m)) + 16)
    d = np.zeros(size + 1, complex)
    for n in range(size, 0, -1):
        d[n - 1] = n / (x * m) - 1 / (d[n] + n / (x * m))
    psi0, psi1 = np.cos(x), np.sin(x)
    chi0, chi1 = -np.sin(x), np.cos(x)
    xi1 = complex(psi1, -chi1)
    pi0, pi1 = np.zeros_like(mu), np.ones_like(mu)
    s1, s2 = np.zeros(mu.size, complex), np.zeros(mu.size, complex)
    scattered = lost = 0.0
    for n in range(1, terms + 1):
        psi = (2 * n - 1) * psi1 / x - psi0
        chi = (2 * n - 1) * chi1 / x - chi0
        xi = complex(psi, -chi)
        a = ((d[n] / m + n / x) * psi - psi1) / ((d[n] / m + n / x) * xi - xi1)
        b = ((d[n] * m + n / x) * psi - psi1) / ((d[n] * m + n / x) * xi - xi1)
        scattered += (2 * n + 1) * (abs(a) ** 2 + abs(b) ** 2)
        lost += (2 * n + 1) * (a + b).real
        f = (2 * n + 1) / (n * (n + 1))
        tau = n * mu * pi1 - (n + 1) * pi0
        s1 += f * (a * pi1 + b * tau)
        s2 += f * (a * tau + b * pi1)
        pi0, pi1 = pi1, ((2 * n + 1) * mu * pi1 - (n + 1) * pi0) / n
        psi0, psi1, chi0, chi1, xi1 = psi1, psi, chi1, chi, xi
    return 2 * scattered / x ** 2, 2 * lost / x ** 2, 0.5 * (abs(s1) ** 2 + abs(s2) ** 2)


spread = np.log(1 + V_EFF)
middle = R_EFF * (1 + V_EFF) ** -2.5
radii = np.exp(np.linspace(np.log(middle) - 3.2 * np.sqrt(spread), np.log(middle) + 4.6 * np.sqrt(spread), 220))
share = np.exp(-0.5 * np.log(radii / middle) ** 2 / spread)


def cloud(wavelength, k):
    scattered = lost = 0.0
    phase = np.zeros(mu.size)
    for r, w in zip(radii, share):
        qs, qe, p = mie(2 * np.pi * r / wavelength, complex(INDEX, k))
        scattered += w * qs * np.pi * r ** 2
        lost += w * qe * np.pi * r ** 2
        phase += w * p * (wavelength / (2 * np.pi)) ** 2
    return scattered / lost, lost, phase / scattered


def measured():
    lobe = lambda g: (1 - g * g) / (1 + g * g - 2 * g * mu) ** 1.5 / (4 * np.pi)
    return ALPHA * lobe(G1) + (1 - ALPHA) * lobe(G2)


if __name__ == '__main__':
    table = []
    for wavelength, albedo in zip(WAVELENGTHS, ALBEDO):
        k = brentq(lambda v: cloud(wavelength, v)[0] - albedo, 1e-5, 0.05, xtol=2e-5)
        got, lost, phase = cloud(wavelength, k)
        phase /= 2 * np.pi * np.trapezoid(phase * np.sin(theta), theta)
        # The other two colours keep their distance from red as the spheres have it.
        side = (theta > np.radians(60)) & (theta < np.radians(110))
        if not table:
            red = phase
        seen = measured() * np.exp(np.mean(np.log(phase[side] / red[side])))
        w = np.clip((np.degrees(theta) - 55) / 25, 0, 1)
        w = w * w * (3 - 2 * w)
        phase = np.exp(np.log(phase) * (1 - w) + np.log(seen) * w)
        table.append(phase / (2 * np.pi * np.trapezoid(phase * np.sin(theta), theta)))
        print(f'# {wavelength * 1000:.0f} nm: absorption index {k:.4f}, albedo {got:.3f}, extinction {lost:.1f} um2 per grain')
    rows = np.array(table).T
    for i in range(0, len(rows), 6):
        print('  ' + ', '.join(f'{v:.4g}' for v in rows[i:i + 6].ravel()) + ',')
