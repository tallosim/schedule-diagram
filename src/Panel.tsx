import { useEffect, useMemo, useState } from 'react';
import type { Base } from './data.ts';
import { Diagram } from './diagram/Diagram.tsx';
import { Key } from './diagram/Key.tsx';
import { majorStations } from './diagram/major.ts';
import { type Run, runsFor } from './diagram/runs.ts';
import { TrainDetails } from './diagram/TrainDetails.tsx';
import { TrainList } from './diagram/TrainList.tsx';
import { useTrains } from './hooks.ts';
import { Icon } from './Icon.tsx';
import { useTexts } from './i18n/index.ts';
import type { Section } from './route/section.ts';
import { addDays, dayNumber } from './shared/days.ts';
import { BUS, type Category, type Line, type Train } from './shared/types.ts';
import type { Split } from './Splitter.tsx';
import { timetablesOn } from './timetables.ts';

interface Props {
  base: Base;
  section: Section;
  title: string;
  /** Present when a single line is shown, which can be trimmed */
  line: Line | null;
  date: string;
  today: string;
  minutes: number;
  dark: boolean;
  split: Split;
  /** Shows a train's whole route on the map, or none */
  onMap: (run: Run | null) => void;
  onDate: (date: string | null) => void;
  onTrim: (from: string | null, to: string | null) => void;
  onClose: () => void;
}

const NO_RUNS: Run[] = [];

export function Panel({ base, section, title, line, date, today, minutes, dark, split, onMap, onDate, onTrim, onClose }: Props) {
  const t = useTexts();
  const { meta, network } = base;
  const [files, retry] = useTrains(section.files);
  const [hidden, setHidden] = useState<number[]>([BUS]);
  const [direction, setDirection] = useState<0 | 1 | -1>(0);
  const [asList, setAsList] = useState(false);
  const [selected, setSelected] = useState<string | null>(null);
  // Stays on from one train to the next, until none is selected
  const [mapped, setMapped] = useState(false);
  const select = (key: string | null) => {
    setSelected(key);
    if (key === null) setMapped(false);
  };

  const all = useMemo(
    () =>
      files.state === 'ready'
        ? runsFor(files.value, section, dayNumber(date) - dayNumber(meta.firstDay))
        : NO_RUNS,
    [files, section, date, meta],
  );
  // From all trains of the day, so that the filters do not change it
  const major = useMemo(() => majorStations(network, section, all), [network, section, all]);
  const oneWay = useMemo(
    () => (direction ? all.filter((r) => r.direction === direction) : all),
    [all, direction],
  );
  const runs = useMemo(() => oneWay.filter((r) => !hidden.includes(r.train.c)), [oneWay, hidden]);
  const run = runs.find((r) => r.key === selected) ?? null;
  const mappedRun = mapped ? run : null;
  useEffect(() => {
    onMap(mappedRun);
    return () => onMap(null);
  }, [mappedRun, onMap]);
  const categories = useMemo(
    () =>
      ([0, 1, 2, 3] as Category[]).map((c) => {
        const trains = oneWay.map((r) => r.train).filter((train) => train.c === c);
        // One key for each colour, the most frequent first
        const colors = new Map<string | undefined, { train: Train; n: number }>();
        for (const train of trains) {
          const same = colors.get(train.color?.[0]);
          if (same) same.n++;
          else colors.set(train.color?.[0], { train, n: 1 });
        }
        const keys: Pick<Train, 'c' | 'color'>[] = [...colors.values()]
          .sort((a, b) => b.n - a.n)
          .map(({ train }) => train);
        return { c, count: trains.length, keys: keys.length ? keys : [{ c }] };
      }),
    [oneWay],
  );

  const name = (i: number) => network.stations[i].name;
  const [first, last] = [section.stations[0], section.stations.at(-1)!];
  const whole = line !== null && section.stations.length === line.stations.length;
  const official = line ? timetablesOn(line, network.book, date) : [];
  const shownKey = section.stations.join();

  return (
    <section className="panel" aria-label={title}>
      <header className="title">
        {line && <span className="badge big">{line.ref}</span>}
        <h2 title={title}>{title}</h2>
        <span className="km">{Math.round(section.km.at(-1)!)} km</span>
        <div className="tabs" role="group" aria-label={t.view}>
          <button type="button" aria-pressed={!asList} onClick={() => setAsList(false)}>
            {t.diagram}
          </button>
          <button type="button" aria-pressed={asList} onClick={() => setAsList(true)}>
            {t.list}
          </button>
        </div>
        <button type="button" className="icon plain" aria-label={t.backToMap} title={t.backToMap} onClick={onClose}>
          <Icon name="close" />
        </button>
      </header>
      <div className="controls">
        {line && (
          <div className="group">
            <label className="field">
              <span>{t.from}</span>
              <select
                value={network.stations[first].id}
                onChange={(e) => onTrim(e.target.value, network.stations[last].id)}
              >
                {line.stations.map((s) => (
                  <option key={s} value={network.stations[s].id} disabled={s === last}>
                    {name(s)}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>{t.to}</span>
              <select
                value={network.stations[last].id}
                onChange={(e) => onTrim(network.stations[first].id, e.target.value)}
              >
                {line.stations.map((s) => (
                  <option key={s} value={network.stations[s].id} disabled={s === first}>
                    {name(s)}
                  </option>
                ))}
              </select>
            </label>
            {!whole && (
              <button type="button" className="plain" onClick={() => onTrim(null, null)}>
                {t.wholeLine}
              </button>
            )}
          </div>
        )}
        <label className="field">
          <span>{t.direction}</span>
          <select value={direction} onChange={(e) => setDirection(Number(e.target.value) as 0 | 1 | -1)}>
            <option value={0}>{t.both}</option>
            <option value={1}>{t.towards(name(last))}</option>
            <option value={-1}>{t.towards(name(first))}</option>
          </select>
        </label>
        <div className="group">
          <div className="stepper">
            <button
              type="button"
              className="icon"
              aria-label={t.previousDay}
              title={t.previousDay}
              disabled={date <= meta.firstDay}
              onClick={() => onDate(addDays(date, -1))}
            >
              <Icon name="left" />
            </button>
            <label>
              <span className="sr-only">{t.date}</span>
              <input
                type="date"
                value={date}
                min={meta.firstDay}
                max={meta.lastDay}
                onChange={(e) => e.target.value && onDate(e.target.value)}
              />
            </label>
            <button
              type="button"
              className="icon"
              aria-label={t.nextDay}
              title={t.nextDay}
              disabled={date >= meta.lastDay}
              onClick={() => onDate(addDays(date, 1))}
            >
              <Icon name="right" />
            </button>
          </div>
          {date !== today && (
            <button type="button" className="plain" onClick={() => onDate(null)}>
              {t.today}
            </button>
          )}
        </div>
        {official.length > 0 && (
          <div className="official">
            {official.length > 1 && <span>{t.official}</span>}
            {official.map(({ label, url }) => {
              const full = label ? `${t.official} ${label} (PDF)` : `${t.officialBook} (PDF)`;
              return (
                <a
                  key={url}
                  href={url}
                  target="_blank"
                  rel="noreferrer"
                  hrefLang="hu"
                  type="application/pdf"
                  aria-label={full}
                  title={full}
                >
                  {official.length > 1 ? label : label ? t.official : t.officialBook}
                  <Icon name="external" />
                </a>
              );
            })}
          </div>
        )}
        <div className="types" role="group" aria-label={t.trainTypes}>
          {categories.map(({ c, count, keys }) => (
            <button
              key={c}
              type="button"
              aria-pressed={!hidden.includes(c)}
              disabled={count === 0}
              onClick={() => setHidden((h) => (h.includes(c) ? h.filter((x) => x !== c) : [...h, c]))}
            >
              {keys.map((train) => (
                <Key key={train.color?.[0] ?? ''} train={train} dark={dark} />
              ))}
              {t.categories[c]} <small>{count}</small>
            </button>
          ))}
        </div>
      </div>

      <div className={files.state === 'loading' ? 'stage busy' : 'stage'}>
        {asList ? (
          <TrainList
            runs={runs}
            section={section}
            stations={network.stations}
            dark={dark}
            selected={selected}
            onSelect={select}
          />
        ) : (
          <Diagram
            key={shownKey}
            name={title}
            section={section}
            stations={network.stations}
            bold={major}
            runs={runs}
            now={date === today ? minutes : null}
            dark={dark}
            selected={run?.key ?? null}
            onSelect={select}
          />
        )}
        {run && (
          <TrainDetails
            run={run}
            section={section}
            stations={network.stations}
            dark={dark}
            split={split}
            mapped={mapped}
            onMapped={setMapped}
            onClose={() => select(null)}
          />
        )}
        {files.state === 'loading' && <p className="notice">{t.loading}</p>}
        {files.state === 'failed' && (
          <p className="notice" role="alert">
            {t.loadFailed}{' '}
            <button type="button" onClick={retry}>
              {t.retry}
            </button>
          </p>
        )}
        {files.state === 'ready' && runs.length === 0 && <p className="notice">{t.noTrains}</p>}
      </div>
      <p className="hint">
        <span aria-live="polite">{t.count(runs.length)}</span>
        {!asList && <span className="help"> · {t.diagramHelp}</span>}
      </p>
    </section>
  );
}
