import { EvidenceTag, SourcesLanguageNote } from './LandingHUD';
import type { Evidence } from '../mission/sites';
import { useT } from '../i18n';

// Entry text: sources.<id>.title / .text. Link labels are the English titles of NASA pages.
type EntryId = 'environment' | 'edl' | 'sites' | 'tech' | 'radiation' | 'transit' | 'modelled' | 'gameplay' | 'attention';
interface Entry { id: EntryId; tag: Evidence; links: { label: string; url: string }[] }

const ENTRIES: Entry[] = [
  {
    id: 'environment', tag: 'OBSERVED',
    links: [
      { label: 'NASA Science · Mars facts', url: 'https://science.nasa.gov/mars/facts/' },
      { label: 'NASA GSFC · Mars fact sheet', url: 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/marsfact.html' },
    ],
  },
  {
    id: 'edl', tag: 'OBSERVED',
    links: [
      { label: 'NASA · Mars 2020 trajectory and atmosphere reconstruction', url: 'https://ntrs.nasa.gov/citations/20210024320' },
      { label: 'NASA · Post-flight analysis of the Mars 2020 landing', url: 'https://ntrs.nasa.gov/citations/20210024126' },
      { label: 'NASA · Human Mars entry, descent and landing study', url: 'https://ntrs.nasa.gov/citations/20160012109' },
      { label: 'NASA · Perseverance parachute deployment', url: 'https://science.nasa.gov/resource/perseverance-deploys-its-parachute-illustration/' },
      { label: 'NASA · Terrain Relative Navigation', url: 'https://www.nasa.gov/directorates/stmd/impact-story-terrain-relative-navigation/' },
    ],
  },
  {
    id: 'sites', tag: 'OBSERVED',
    links: [
      { label: 'USGS Astrogeology · HiRISE and CTX pictures and heights', url: 'https://stac.astrogeology.usgs.gov/docs/' },
      { label: 'HiRISE · Jezero Crater, NASA/JPL/University of Arizona', url: 'https://www.uahirise.org/ESP_045994_1985' },
      { label: 'NASA · Jezero crater elevation', url: 'https://science.nasa.gov/photojournal/jezero-crater-elevation-graph/' },
      { label: 'NASA/JPL · InSight landing site', url: 'https://www.jpl.nasa.gov/news/press_kits/insight/landing/mission/landing-site' },
      { label: 'NASA/JPL · Utopia Planitia ice deposit', url: 'https://www.jpl.nasa.gov/news/mars-ice-deposit-holds-as-much-water-as-lake-superior/' },
      { label: 'NASA PDS · MOLA topography archive', url: 'https://pds-geosciences.wustl.edu/missions/mgs/megdr.html' },
      { label: 'USGS · Mars Viking colorized global mosaic', url: 'https://astrogeology.usgs.gov/search/map/mars_viking_colorized_global_mosaic_232m' },
    ],
  },
  {
    id: 'tech', tag: 'OBSERVED',
    links: [
      { label: 'NASA · ISS water recovery milestone', url: 'https://www.nasa.gov/missions/station/iss-research/nasa-achieves-water-recovery-milestone-on-international-space-station/' },
      { label: 'NASA/JPL · MOXIE completes its mission', url: 'https://www.jpl.nasa.gov/news/nasas-oxygen-generating-experiment-moxie-completes-mars-mission/' },
      { label: 'NASA · KRUSTY fission test', url: 'https://www.nasa.gov/news-release/demonstration-proves-nuclear-fission-system-can-provide-space-exploration-power/' },
      { label: 'NASA · Dust storms and safe mode', url: 'https://science.nasa.gov/resource/mars-report-dust-storms-on-mars/' },
    ],
  },
  {
    id: 'radiation', tag: 'OBSERVED',
    links: [
      { label: 'NASA/JPL · Solar storm doubles radiation at the Martian surface', url: 'https://www.jpl.nasa.gov/news/large-solar-storm-sparks-global-aurora-and-doubles-radiation-levels-on-the-martian-surface/' },
    ],
  },
  {
    id: 'transit', tag: 'MODELLED',
    links: [
      { label: 'Sentinel-2 cloudless (s2maps.eu) by EOX IT Services GmbH · contains modified Copernicus Sentinel data 2016 & 2017 · CC BY 4.0', url: 'https://s2maps.eu' },
      { label: 'Terrain Tiles on AWS · SRTM elevation, courtesy of USGS', url: 'https://registry.opendata.aws/terrain-tiles' },
      { label: 'NASA GIBS · Global Imagery Browse Services', url: 'https://nasa-gibs.github.io/gibs-api-docs/' },
      { label: 'NASA Visible Earth · Blue Marble', url: 'https://visibleearth.nasa.gov/collection/1484/blue-marble' },
      { label: 'NASA · Artemis II press kit (countdown and ascent)', url: 'https://www.nasa.gov/wp-content/uploads/2026/01/artemis-ii-press-kit.pdf' },
      { label: 'NASA · Artemis II launch day updates', url: 'https://www.nasa.gov/blogs/missions/2026/04/01/live-artemis-ii-launch-day-updates/' },
      { label: 'NASA · Space Launch System reference guide', url: 'https://www.nasa.gov/wp-content/uploads/2022/03/sls-reference-guide-2022-v2-508-0.pdf' },
      { label: 'NASA GSFC · Earth fact sheet', url: 'https://nssdc.gsfc.nasa.gov/planetary/factsheet/earthfact.html' },
    ],
  },
  {
    id: 'modelled', tag: 'MODELLED',
    links: [
      { label: 'Chen-Chen et al. 2019 · Martian dust seen by Curiosity', url: 'https://arxiv.org/abs/1905.01074' },
      { label: 'Schneegans et al. 2024 · Rendering atmospheres with Mie theory', url: 'https://doi.org/10.1111/cgf.15010' },
    ],
  },
  {
    id: 'gameplay', tag: 'GAMEPLAY',
    links: [],
  },
  {
    id: 'attention', tag: 'GAMEPLAY',
    links: [],
  },
];

export function SourcesPanel({ onClose }: { onClose: () => void }) {
  const tr = useT();
  return (
    <div className="modal-scrim source-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <section className="source-panel" role="dialog" aria-label={tr.t('sources.aria')}>
        <button className="panel-close" onClick={onClose} aria-label={tr.t('sources.closeAria')}>×</button>
        <div className="hud-kicker u">{tr.t('sources.kicker')}</div>
        <h2>{tr.t('sources.title')}</h2>
        <p className="source-intro">{tr.t('sources.intro')}</p>
        {ENTRIES.map((entry) => (
          <div className="source-entry" key={entry.id}>
            <EvidenceTag tag={entry.tag} />
            <div>
              <b>{tr.t(`sources.${entry.id}.title`)}</b>
              <p>{tr.t(`sources.${entry.id}.text`)}</p>
              {entry.links.map((link) => <a key={link.url} href={link.url} target="_blank" rel="noreferrer">{link.label} <span className="flip">↗</span></a>)}
            </div>
          </div>
        ))}
        <SourcesLanguageNote />
        <div className="source-footer u"><span>{tr.t('sources.footerLeft')}</span><span>{tr.t('sources.footerRight')}</span></div>
      </section>
    </div>
  );
}
