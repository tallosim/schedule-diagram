import { useEffect, useMemo, useRef, useState } from 'react';
import type { Base } from './data.ts';
import { Flag } from './Flag.tsx';
import type { Run } from './diagram/runs.ts';
import { useBase, useClock, useView } from './hooks.ts';
import { Icon } from './Icon.tsx';
import { TextContext, texts, useTexts } from './i18n/index.ts';
import { sectionGeometry } from './map/geometry.ts';
import { type MapPopup, MapView } from './map/MapView.tsx';
import { trainRoute } from './map/train.ts';
import { Panel } from './Panel.tsx';
import { lineSection, routeSection, type Section } from './route/section.ts';
import { type Hit, Search } from './Search.tsx';
import { Splitter, useSplit } from './Splitter.tsx';
import { setDark, useDark } from './theme.ts';
import type { View } from './url.ts';

const NOTHING: never[] = [];

export function App() {
  const [view, update] = useView();
  const [base, retry] = useBase();
  const t = texts[view.lang];
  useEffect(() => {
    document.documentElement.lang = view.lang;
  }, [view.lang]);

  return (
    <TextContext.Provider value={t}>
      {base.state === 'ready' ? (
        <Main base={base.value} view={view} update={update} />
      ) : (
        <main className="splash">
          <h1>{t.title}</h1>
          {base.state === 'loading' ? (
            <p>{t.loading}</p>
          ) : (
            <p role="alert">
              {t.loadFailed}{' '}
              <button type="button" onClick={retry}>
                {t.retry}
              </button>
            </p>
          )}
        </main>
      )}
    </TextContext.Provider>
  );
}

interface MainProps {
  base: Base;
  view: View;
  update: (patch: Partial<View>) => void;
}

function Main({ base, view, update }: MainProps) {
  const t = useTexts();
  const { network, meta } = base;
  const dark = useDark();
  const otherLang = view.lang === 'hu' ? 'en' : 'hu';
  const { today, minutes } = useClock();
  const side = useRef<HTMLDivElement>(null);
  const top = useRef<HTMLElement>(null);
  const split = useSplit();
  const [popup, setPopup] = useState<(Omit<MapPopup, 'x' | 'y'> & { x?: number; y?: number }) | null>(null);
  const [mappedRun, setMappedRun] = useState<Run | null>(null);
  const [focus, setFocus] = useState<{ station: number } | null>(null);
  /** With a diagram open the search is folded away behind its button until asked for */
  const [searching, setSearching] = useState(false);

  useEffect(() => {
    const close = (e: KeyboardEvent) => e.key === 'Escape' && setPopup(null);
    addEventListener('keydown', close);
    return () => removeEventListener('keydown', close);
  }, []);

  const byId = useMemo(() => new Map(network.stations.map((s, i) => [s.id, i])), [network]);
  const clamp = (d: string) => (d < meta.firstDay ? meta.firstDay : d > meta.lastDay ? meta.lastDay : d);
  const date = clamp(view.date ?? today);

  const line = view.mode === 'line' ? (network.lines.find((l) => l.id === view.line) ?? null) : null;
  const routeKey = view.route.join();
  const points = useMemo(() => routeKey.split(',').map((id) => byId.get(id) ?? null), [routeKey, byId]);
  const section = useMemo((): Section | null => {
    if (view.mode === 'line') {
      return line && lineSection(line, byId.get(view.from ?? ''), byId.get(view.to ?? ''));
    }
    return points.every((p) => p !== null) ? routeSection(network, points as number[]) : null;
  }, [view.mode, view.from, view.to, line, points, network, byId]);

  const geometry = useMemo(
    () => (section ? sectionGeometry(section, network, base.shapes) : NOTHING),
    [section, network, base],
  );
  const train = useMemo(() => mappedRun && trainRoute(mappedRun, network, base.shapes), [mappedRun, network, base]);
  const marked = useMemo(
    () =>
      view.mode === 'route'
        ? points.flatMap((p, i) =>
            p === null ? [] : [{ station: p, label: i === 0 ? 'A' : i === points.length - 1 ? 'B' : '' }],
          )
        : NOTHING,
    [view.mode, points],
  );

  const name = (i: number) => network.stations[i].name;
  const title = line
    ? line.name
    : section
      ? points.map((p) => name(p!)).join(' – ')
      : '';
  useEffect(() => {
    document.title = title ? `${line ? `${line.ref} ` : ''}${title} · ${t.title}` : t.title;
  }, [title, line, t]);

  const showSearch = !section || searching;
  const showLine = (id: string) => {
    setPopup(null);
    setSearching(false);
    update({ mode: 'line', line: id, from: null, to: null });
  };
  const setPoint = (index: number, station: number | null) => {
    const route = view.mode === 'route' ? [...view.route] : ['', ''];
    route[index < 0 ? route.length + index : index] = station === null ? '' : network.stations[station].id;
    setPopup(null);
    setSearching(false);
    update({ mode: 'route', route });
  };
  const addVia = (station: number) => {
    setPopup(null);
    setSearching(false);
    const route = view.mode === 'route' ? view.route : ['', ''];
    update({ mode: 'route', route: [...route.slice(0, -1), network.stations[station].id, route.at(-1)!] });
  };
  const goTo = (hit: Hit) => {
    if (hit.kind === 'line') return showLine(hit.id);
    setSearching(false);
    setFocus({ station: hit.index });
    setPopup({ station: hit.index, lines: [] });
  };
  const linesAt = (station: number) => network.lines.filter((l) => l.stations.includes(station));
  const popupLines =
    popup?.station !== undefined
      ? linesAt(popup.station)
      : network.lines.filter((l) => popup?.lines.includes(l.id));

  const credits = (
    <footer>
      {t.credit(meta.feedVersion.slice(0, 8).replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3'), meta.osmDate).map((c) => (
        <span key={c}>{c}</span>
      ))}
    </footer>
  );

  return (
    // Without a line or route the map fills the window, with the search on top of it
    <div className={section ? 'app open' : 'app'} style={split.style}>
      <div className="side" ref={side}>
        <header className="top" ref={top}>
          <h1>
            <img src="./icon.svg" alt="" width="24" height="24" />
            {t.title}
          </h1>
          <div className="settings">
            {section && (
              <button
                type="button"
                className="icon"
                aria-expanded={searching}
                aria-label={searching ? t.closeSearch : t.search}
                title={searching ? t.closeSearch : t.search}
                onClick={() => setSearching(!searching)}
              >
                <Icon name={searching ? 'close' : 'search'} />
              </button>
            )}
            <button
              type="button"
              className="icon"
              aria-label={dark ? t.lightTheme : t.darkTheme}
              title={dark ? t.lightTheme : t.darkTheme}
              onClick={() => setDark(!dark)}
            >
              <Icon name={dark ? 'sun' : 'moon'} />
            </button>
            <button
              type="button"
              className="icon"
              lang={otherLang}
              aria-label={t.switchLang}
              title={t.switchLang}
              onClick={() => update({ lang: otherLang })}
            >
              <Flag lang={otherLang} />
            </button>
          </div>
          {showSearch && (
            <>
              <div className="tabs" role="group">
                <button type="button" aria-pressed={view.mode === 'line'} onClick={() => update({ mode: 'line' })}>
                  {t.lineMode}
                </button>
                <button type="button" aria-pressed={view.mode === 'route'} onClick={() => update({ mode: 'route' })}>
                  {t.routeMode}
                </button>
              </div>
              {view.mode === 'line' ? (
                <Search network={network} label={t.search} hideLabel autoFocus={searching} onPick={goTo} />
              ) : (
                <div className="route">
                  {points.map((p, i) => {
                    const end = i === points.length - 1;
                    return (
                      // Fields are told apart by their place in the route
                      <div className="point" key={i}>
                        <Search
                          network={network}
                          stationsOnly
                          label={i === 0 ? t.start : end ? t.end : t.via}
                          value={p === null ? '' : name(p)}
                          onPick={(hit) => hit.kind === 'station' && setPoint(i, hit.index)}
                        />
                        {i > 0 && !end && (
                          <button
                            type="button"
                            className="icon"
                            aria-label={`${t.remove}: ${p === null ? t.via : name(p)}`}
                            onClick={() => update({ route: view.route.filter((_, j) => j !== i) })}
                          >
                            <Icon name="close" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                  <div className="group">
                    <button type="button" onClick={() => update({ route: view.route.toReversed() })}>
                      <Icon name="swap" />
                      {t.swap}
                    </button>
                    <button
                      type="button"
                      disabled={points.some((p) => p === null)}
                      onClick={() => update({ route: [...view.route.slice(0, -1), '', view.route.at(-1)!] })}
                    >
                      <Icon name="plus" />
                      {t.via}
                    </button>
                  </div>
                </div>
              )}
            </>
          )}
          {!section &&
            (view.mode === 'route' && points.every((p) => p !== null) ? (
              <p className="intro" role="alert">
                {t.noRoute}
              </p>
            ) : (
              <p className="intro">{view.mode === 'line' ? t.chooseLineHint : t.chooseRouteHint}</p>
            ))}
        </header>
        <div className="map-area">
          <MapView
            base={base}
            dark={dark}
            selected={geometry}
            train={train}
            marked={marked}
            focus={focus}
            covered={() => {
              const [card, area] = [top.current!, side.current!].map((e) => e.getBoundingClientRect());
              return getComputedStyle(top.current!).position === 'absolute' ? card.bottom - area.top : 0;
            }}
            onMove={() => setPopup(null)}
            onPick={(p) => {
              if (p.station !== undefined) setPopup(p);
              else if (p.lines.length === 1) showLine(p.lines[0]);
              else setPopup(p.lines.length ? p : null);
            }}
          />
          {popup && (
            <div
              className={popup.x === undefined ? 'popup centred' : 'popup'}
              ref={(el) => {
                // Keep it inside the map: above the pointer in the lower half, and off the sides
                if (!el || popup.x === undefined || popup.y === undefined) return;
                const area = el.offsetParent as HTMLElement;
                const half = el.offsetWidth / 2 + 8;
                el.style.left = `${Math.max(half, Math.min(area.clientWidth - half, popup.x))}px`;
                const above = popup.y > area.clientHeight / 2;
                el.style.top = above ? 'auto' : `${popup.y + 14}px`;
                el.style.bottom = above ? `${area.clientHeight - popup.y + 14}px` : 'auto';
              }}
              role="dialog"
              aria-label={popup.station === undefined ? t.severalLines : name(popup.station)}
            >
              <header>
                <strong>{popup.station === undefined ? t.severalLines : name(popup.station)}</strong>
                <button type="button" className="icon" aria-label={t.close} onClick={() => setPopup(null)}>
                  <Icon name="close" />
                </button>
              </header>
              {popup.station !== undefined && (
                <div className="group">
                  <button type="button" onClick={() => setPoint(0, popup.station!)}>
                    {t.setStart}
                  </button>
                  {view.mode === 'route' && view.route.every(Boolean) && (
                    <button type="button" onClick={() => addVia(popup.station!)}>
                      {t.setVia}
                    </button>
                  )}
                  <button type="button" onClick={() => setPoint(-1, popup.station!)}>
                    {t.setEnd}
                  </button>
                </div>
              )}
              {popupLines.length > 0 && (
                <ul aria-label={t.linesHere}>
                  {popupLines.map((l) => (
                    <li key={l.id}>
                      <button type="button" onClick={() => showLine(l.id)}>
                        <span className="badge">{l.ref}</span> {l.name}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
        {!section && credits}
      </div>

      {section && (
        <>
          <Splitter of="map" pane={side} split={split} />
          <main>
            <Panel
              // Filters and the selected train belong to one line or route
              key={line ? line.id : routeKey}
              base={base}
              section={section}
              title={title}
              line={line}
              date={date}
              today={clamp(today)}
              minutes={minutes}
              dark={dark}
              split={split}
              onMap={setMappedRun}
              onDate={(d) => update({ date: d })}
              onTrim={(from, to) => update({ from, to })}
              onClose={() => {
                setPopup(null);
                setSearching(false);
                update(line ? { line: null, from: null, to: null } : { route: ['', ''] });
              }}
            />
            {credits}
          </main>
        </>
      )}
    </div>
  );
}
