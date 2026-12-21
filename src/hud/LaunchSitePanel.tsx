import { useMemo, useRef, type KeyboardEvent } from 'react';
import { LAUNCH_SITES, launchSiteById, spinGain, type LaunchSite, type LaunchSiteId } from '../mission/launchSites';
import { useT } from '../i18n';
import { regionName } from '../i18n/format';
import { EvidenceTag, SourcesLanguageNote, TagLetter } from './LandingHUD';

// Two regional-indicator letters make a flag. Systems without flag pictures show the letters.
const flagOf = (region: string) => String.fromCodePoint(...[...region].map((letter) => 0x1f1a5 + letter.charCodeAt(0)));

// First screen of the mission: where on Earth it starts. The choice changes the place that is
// seen during the launch (coast, sea, mountains, light, flight direction), not the rules on Mars.
export function LaunchSitePanel({ focus, onFocus, onConfirm }: { focus: LaunchSiteId; onFocus: (id: LaunchSiteId) => void; onConfirm: (id: LaunchSiteId) => void }) {
  const tr = useT();
  const site = launchSiteById(focus);
  const list = useRef<HTMLDivElement>(null);
  const country = useMemo(() => {
    const names = new Map(LAUNCH_SITES.map((item) => [item.id, regionName(tr, item.region)]));
    return (item: LaunchSite) => names.get(item.id) ?? item.region;
  }, [tr]);
  const gain = spinGain(site);

  // One stop for the Tab key; the arrow keys move through the list, as in any group of choices.
  const onKeyDown = (event: KeyboardEvent) => {
    const at = LAUNCH_SITES.findIndex((item) => item.id === focus);
    const next = { ArrowDown: at + 1, ArrowRight: at + 1, ArrowUp: at - 1, ArrowLeft: at - 1, Home: 0, End: LAUNCH_SITES.length - 1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    const index = (next + LAUNCH_SITES.length) % LAUNCH_SITES.length;
    onFocus(LAUNCH_SITES[index].id);
    list.current?.querySelectorAll('button')[index]?.focus();
  };

  return (
    <section className="site-eval launch-eval hud-sheet" aria-label={tr.t('launchSite.aria')}>
      <div className="mission-marker u"><b>01</b> {tr.t('approach.phase')} <i>/</i> {tr.t('launchSite.marker')}</div>
      <h2 className="eval-question">{tr.t('launchSite.question')}</h2>
      <p className="site-why">{tr.m('launchSite.why')}</p>

      <div className="launch-list" role="radiogroup" aria-label={tr.t('launchSite.aria')} ref={list} onKeyDown={onKeyDown}>
        {LAUNCH_SITES.map((item, index) => (
          <button key={item.id} type="button" role="radio" aria-checked={item.id === focus} tabIndex={item.id === focus ? 0 : -1} className={item.id === focus ? 'is-focus' : ''} onClick={() => onFocus(item.id)}>
            <i>{tr.n(index + 1)}</i>
            <span className="launch-name"><b><bdi>{item.name}</bdi></b><small><span aria-hidden>{flagOf(item.region)}</span> {country(item)}</small></span>
            <span className={'launch-status is-' + item.status}>{tr.t(`launchSite.status.${item.status}`)}</span>
          </button>
        ))}
      </div>

      <div className="eval-focus" aria-live="polite">
        <span className="eval-coords"><bdi dir="ltr">{site.coords}</bdi></span>
        <h3><bdi>{site.name}</bdi></h3>
        <p className="eval-summary">{tr.t(`launchSite.${site.id}.summary`)} <EvidenceTag tag={site.tag} /></p>
        <dl className="eval-tradeoff">
          <div className="is-gain"><dt>{tr.t('site.gains')}</dt><dd>{tr.t(`launchSite.${site.id}.gains`)}</dd></div>
          <div className="is-risk"><dt>{tr.t('site.risks')}</dt><dd>{tr.t(`launchSite.${site.id}.risks`)}</dd></div>
        </dl>
        <dl className="readout-list launch-facts">
          <div><dt>{tr.t('launchSite.path')}</dt><dd>{tr.t(`launchSite.${site.id}.path`)} <TagLetter tr={tr} tag="MODELLED" /></dd></div>
          <div><dt>{tr.t('launchSite.spin')}</dt><dd className={gain < 0 ? 'is-warn' : ''}><bdi dir="ltr">{tr.t('launchSite.spinValue', { value: (gain < 0 ? '−' : '+') + tr.n(Math.abs(gain)) })}</bdi> <TagLetter tr={tr} tag="MODELLED" /></dd></div>
        </dl>
      </div>

      <details className="eval-notes">
        <summary>{tr.t('launchSite.sources', { site: site.name })}</summary>
        <div className="site-sources">
          {site.sources.map((source) => <a key={source.url} href={source.url} target="_blank" rel="noreferrer">{source.label} <span className="flip">↗</span></a>)}
          <SourcesLanguageNote />
        </div>
      </details>

      <div className="sheet-actions">
        <p className="hud-footnote">{tr.t('launchSite.footnote')}</p>
        <button className="primary-action" onClick={() => onConfirm(site.id)}><span className="u">{tr.t('launchSite.confirm', { site: site.name })}</span><b className="flip">→</b></button>
      </div>
    </section>
  );
}
