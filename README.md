<div align="center">

# MARS 2100: Humanity's Next Home

**An interactive 3D mission from a launch pad on Earth to a surviving outpost on Mars.**

Choose a launch site, ride the rocket, land on Mars and keep the crew alive through a dust storm.<br>
Runs in the browser, in 15 languages.

**[▶ Play it in your browser](https://rasidi3112.github.io/mars-2100/)**

<img src="docs/media/mars2100-demo.gif" width="720" alt="MARS 2100 in a few frames: choosing a launch site on the Earth globe, the pad on Lombok, the crew boarding, liftoff and the climb to space, then the cruise, the Mars globe, the glowing heat shield, the parachute, the powered descent over Jezero, touchdown, two astronauts beside the lander, the outpost and the mission report.">

![Built with React Three Fiber](https://img.shields.io/badge/3D-React%20Three%20Fiber-c96a3c)
![15 languages](https://img.shields.io/badge/languages-15-5b8c5a)
![Earth and Mars data from NASA and USGS](https://img.shields.io/badge/Earth%20%26%20Mars%20data-NASA%20%2F%20USGS-6b5b95)
![Phone, tablet and desktop](https://img.shields.io/badge/plays%20on-phone%20%C2%B7%20tablet%20%C2%B7%20desktop-3d7ea6)

</div>

## Launch sites

<img src="docs/media/launch-site.jpg" alt="Launch site selection: an Earth globe with numbered markers and the flight path from Lombok, next to a list of five launch sites with their country and status." width="860">

| | Launch site | Country or region | Status |
|:---:|---|---|---|
| 🇮🇩 | **Lombok** | Indonesia | Fictional pad, created for this simulator |
| 🇮🇩 | **Biak** | Indonesia | Proposed national spaceport |
| 🇬🇫 | **Guiana Space Centre** | French Guiana | In use |
| 🇺🇸 | **Kennedy Space Center** | United States | In use |
| 🇨🇳 | **Wenchang Space Launch Site** | China | In use |

Each site has its own coast, relief, light and flight direction, built from satellite images and elevation data.

## The mission

| Board on Earth | Lift off |
|:---:|:---:|
| <img src="docs/media/boarding.jpg" alt="Crew boarding: astronauts in orange suits walk the access arm into the White Room beside the capsule." width="420"> | <img src="docs/media/liftoff.jpg" alt="Liftoff: the rocket rises beside its tower above clouds of smoke lit by the engines." width="420"> |
| **Leave Earth** | **Choose a landing site** |
| <img src="docs/media/launch.jpg" alt="Leaving Earth: the rocket climbs above a deck of clouds, with the coast of Lombok below." width="420"> | <img src="docs/media/site-selection.jpg" alt="Site selection: the Mars globe with Jezero Crater, Utopia Planitia and Elysium Planitia compared side by side." width="420"> |
| **Cast off the cruise stage** | **Enter the atmosphere** |
| <img src="docs/media/cruise-stage.jpg" alt="Cruise stage separation: the capsule and its solar wings 1,600 km above Mars." width="420"> | <img src="docs/media/entry.jpg" alt="Peak heating: the tiles of the heat shield glow at 1,600 °C, with a wake of hot gas behind the capsule." width="420"> |
| **Open the parachute** | **Come down over Jezero** |
| <img src="docs/media/parachute.jpg" alt="Parachute inflation: an orange and white parachute 21.5 m wide slows the capsule 12 km up." width="420"> | <img src="docs/media/descent.jpg" alt="Powered descent: the lander brakes 100 m above the rippled floor of Jezero, the crater rim on the horizon." width="420"> |
| **Touch down** | **Take the first steps** |
| <img src="docs/media/touchdown.jpg" alt="Final approach: exhaust drives streaks of dust outward under the lander during the steering check." width="420"> | <img src="docs/media/first-steps.jpg" alt="The first day: one astronaut waves beside the lander and the rover." width="420"> |
| **Build and run the outpost** | **Read the mission report** |
| <img src="docs/media/outpost.jpg" alt="The outpost: habitat inside a wall of soil bags, greenhouse, solar arrays, water recovery and battery bank." width="420"> | <img src="docs/media/report.jpg" alt="Mission report: resilience score, power chart and the consequences of each decision." width="420"> |

Every choice carries forward: the landing site sets sunlight, water and hazards, the descent decides the damage, and the systems you build decide who survives a dust storm and a solar flare. A simple and a detailed reading level use the same numbers and rules.

## Run it locally

```bash
npm install
npm run dev
```

| Command | Purpose |
|---|---|
| `npm run build` | Type-check and build for production |
| `npm run lint` | Lint the code |
| `npm run i18n:check` | Check all translations against English (Node 22.18+) |

Built with React, TypeScript, Three.js, React Three Fiber and Vite. Pushes to `main` are published to GitHub Pages. A browser with WebGL 2 is required. Layouts were tested in Chromium at phone and desktop sizes, not in Safari, Firefox or on real phones. Translations still need review by native speakers.

## Data and accuracy

The app labels its facts **OBSERVED** (measured), **MODELLED** (calculated or simplified) or **GAMEPLAY** (invented for the game).

| What you see | Data |
|---|---|
| Earth globe | NASA Blue Marble, Black Marble 2016 and VIIRS clouds of 20 March 2021 |
| Launch sites | Sentinel-2 cloudless 2016 (EOX), NASA Blue Marble, SRTM elevation |
| Countdown and ascent | NASA Artemis II and Space Launch System references, rounded |
| Mars globe | USGS/NASA Viking colour mosaic, NASA MOLA relief at true height |
| Ground of the landing sites | HiRISE (31 cm per pixel), CTX, THEMIS and Viking pictures; HiRISE, CTX and HRSC/MOLA heights |
| Flight to the surface | The reconstructed flight of NASA's Perseverance, 18 February 2021 |
| Sky and haze | Computed from dust in the air, with scattering measured by Curiosity |
| Small stones, dust, glow and exhaust | Modelled |
| Vehicle, pads, outpost and crew | Conceptual, not models of real hardware |

<details>
<summary><b>NASA reference values for the launch</b></summary>

| Event | Time | Reference value |
|---|---|---|
| Crew boards through the White Room | about 4 h before launch | — |
| Crew access arm retracts | T−8 min | — |
| Main engines start | T−6.36 s | — |
| Tower clear, roll and pitch | +0:09 | — |
| Supersonic | +0:56 | — |
| Maximum dynamic pressure | +1:10 | — |
| Booster separation | +2:08 | 43.3 km, Mach 4.3 |
| Abort system jettison | +3:18 | — |
| Main engine cutoff | +8:06 | 28,003 km/h |
| Stage separation | +8:18 | more than 161.5 km |

From the Artemis II press kit, the launch day updates and the SLS Reference Guide. Values in between are interpolated; this is not a flight trajectory.

</details>

<details>
<summary><b>NASA reference values for the landing</b></summary>

| Event | Since entry | Height | Speed |
|---|---|---|---|
| Cruise stage separation | −10:00 | about 1,600 km | 16,600 km/h |
| Entry interface | 0:00 | 131 km | 19,200 km/h |
| Peak heating, about 1,600 °C | +1:08 | 42 km | 18,400 km/h |
| Peak deceleration, 10.7 g | +1:23 | 27 km | 15,000 km/h |
| Parachute, Mach 1.8 | +4:01 | 12.6 km | 1,490 km/h |
| Heat shield released | +4:23 | 10.5 km | 520 km/h |
| Backshell separation | +5:58 | 2.2 km | 300 km/h |

Times and values from the reconstructed flight; heights are above the landing point in Jezero, and the first row is extrapolated. After that Perseverance used a sky crane; this lander brakes on its engines and sets down on legs, like InSight. A real lander for a crew would be far too heavy for a parachute: NASA's studies brake it with engines instead.

</details>

<details>
<summary><b>Sources</b></summary>

**Earth and launch**

- [NASA GIBS: Global Imagery Browse Services](https://nasa-gibs.github.io/gibs-api-docs/)
- [NASA Earth Observatory: Blue Marble](https://science.nasa.gov/earth/earth-observatory/collections/blue-marble/)
- [NASA: Artemis II press kit](https://www.nasa.gov/wp-content/uploads/2026/01/artemis-ii-press-kit.pdf)
- [NASA: Artemis II launch day updates](https://www.nasa.gov/blogs/missions/2026/04/01/live-artemis-ii-launch-day-updates/)
- [NASA: Space Launch System Reference Guide (2022)](https://www.nasa.gov/wp-content/uploads/2022/03/sls-reference-guide-2022-v2-508-0.pdf)
- [EOX: Sentinel-2 cloudless](https://s2maps.eu)
- [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles)

**Mars**

- [NASA Science: Mars facts](https://science.nasa.gov/mars/facts/)
- [NASA/NSSDC: Mars fact sheet](https://nssdc.gsfc.nasa.gov/planetary/factsheet/marsfact.html)
- [NASA PDS: MOLA MEGDR topography archive](https://pds-geosciences.wustl.edu/missions/mgs/megdr.html)
- [USGS Astrogeology: Mars Viking colorized global mosaic](https://astrogeology.usgs.gov/search/map/mars_viking_colorized_global_mosaic_232m)
- [USGS Astrogeology: Analysis Ready Data (HiRISE and CTX pictures and heights)](https://stac.astrogeology.usgs.gov/docs/)
- [University of Arizona: HiRISE](https://www.uahirise.org/ESP_045994_1985), credit NASA/JPL/University of Arizona
- [Chen-Chen et al. 2019: how Martian dust scatters light, from Curiosity's cameras](https://arxiv.org/abs/1905.01074)
- [Schneegans et al. 2024: rendering of atmospheres with Mie theory](https://doi.org/10.1111/cgf.15010)
- [NASA/JPL: Jezero hazard map](https://www.jpl.nasa.gov/images/jezeros-hazard-map)
- [NASA: Jezero crater elevation graph](https://science.nasa.gov/photojournal/jezero-crater-elevation-graph/)
- [NASA/JPL: InSight landing site](https://www.jpl.nasa.gov/news/press_kits/insight/landing/mission/landing-site)
- [NASA/JPL: Utopia Planitia buried ice (SHARAD)](https://www.jpl.nasa.gov/news/mars-ice-deposit-holds-as-much-water-as-lake-superior/)
- [NASA Science: Dust storms and safe mode](https://science.nasa.gov/resource/mars-report-dust-storms-on-mars/)

**Landing and life support**

- [NASA: Mars 2020 trajectory, aerodynamics and atmosphere reconstruction](https://ntrs.nasa.gov/citations/20210024320)
- [NASA: Post-flight analysis of the Mars 2020 landing](https://ntrs.nasa.gov/citations/20210024126)
- [NASA: Human Mars entry, descent and landing study](https://ntrs.nasa.gov/citations/20160012109)
- [NASA: Perseverance parachute deployment](https://science.nasa.gov/resource/perseverance-deploys-its-parachute-illustration/)
- [NASA: Terrain Relative Navigation](https://www.nasa.gov/directorates/stmd/impact-story-terrain-relative-navigation/)
- [NASA: ISS water recovery milestone](https://www.nasa.gov/missions/station/iss-research/nasa-achieves-water-recovery-milestone-on-international-space-station/)
- [NASA/JPL: MOXIE completes its mission](https://www.jpl.nasa.gov/news/nasas-oxygen-generating-experiment-moxie-completes-mars-mission/)
- [NASA: KRUSTY fission power test](https://www.nasa.gov/news-release/demonstration-proves-nuclear-fission-system-can-provide-space-exploration-power/)

</details>

The maps are rebuilt from their sources by the scripts in [`scripts/`](scripts).

## License and credits

Code: [MIT License](LICENSE). NASA and USGS data: public domain. HiRISE pictures: NASA/JPL/University of Arizona. Launch-site imagery: [Sentinel-2 cloudless – https://s2maps.eu](https://s2maps.eu) by EOX IT Services GmbH (contains modified Copernicus Sentinel data 2016 & 2017), [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), colour-corrected and retouched for this project. Elevation: SRTM courtesy of the U.S. Geological Survey, ETOPO1 from NOAA.

This is an independent educational project. It is not affiliated with or endorsed by NASA, USGS or any launch site.

Developed by [rasidi3112](https://github.com/rasidi3112).
