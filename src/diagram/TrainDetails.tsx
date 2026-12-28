import { useRef } from 'react';
import { Icon } from '../Icon.tsx';
import { useTexts } from '../i18n/index.ts';
import type { Section } from '../route/section.ts';
import { BUS, type Station } from '../shared/types.ts';
import { type Split, Splitter } from '../Splitter.tsx';
import { clock } from '../time.ts';
import { lineStyle } from './colors.ts';
import { Key } from './Key.tsx';
import type { Run } from './runs.ts';
import { Agency, SymbolIcon, TrainName } from './TrainName.tsx';

interface Props {
  run: Run;
  section: Section;
  stations: Station[];
  dark: boolean;
  split: Split;
  /** Whether the map shows the whole route */
  mapped: boolean;
  onMapped: (mapped: boolean) => void;
  onClose: () => void;
}

/** Every stop of one train, also those outside the section. */
export function TrainDetails({ run, section, stations, dark, split, mapped, onMapped, onClose }: Props) {
  const t = useTexts();
  const pane = useRef<HTMLElement>(null);
  const inside = new Set(section.stations);
  const stops = run.train.t.flatMap((time, i) => (time === 0 ? [] : [{ i, station: run.path.s[i], time }]));
  return (
    <aside
      className={run.train.c === BUS ? 'details dashed' : 'details'}
      style={lineStyle(run.train, dark)}
      ref={pane}
      aria-label={run.train.label}
    >
      <Splitter of="details" pane={pane} split={split} />
      <div className="scroll">
        <header>
          <div>
            <h3>
              <Key train={run.train} dark={dark} />
              <TrainName train={run.train} />
              <Agency train={run.train} />
            </h3>
            <p>
              → {run.train.to} · {t.categories[run.train.c]}
              {run.offset !== 0 && ` · ${t.previousDayTrain}`}
            </p>
            <button type="button" className="map-route" aria-pressed={mapped} onClick={() => onMapped(!mapped)}>
              <Icon name="route" />
              {t.routeOnMap}
            </button>
          </div>
          <button type="button" className="icon" aria-label={t.close} onClick={onClose}>
            <Icon name="close" />
          </button>
        </header>
        <table>
          <thead className="sr-only">
            <tr>
              <th scope="col">{t.arrival}</th>
              <th scope="col">{t.departure}</th>
              <th scope="col">{t.stations}</th>
            </tr>
          </thead>
          <tbody>
            {stops.map(({ i, station, time }, n) => (
              <tr key={i} className={inside.has(station) ? 'inside' : undefined}>
                <td>{n > 0 && time[0] !== time[1] ? clock(time[0]) : ''}</td>
                <td>{clock(n === stops.length - 1 ? time[0] : time[1])}</td>
                <td>
                  {stations[station].name}
                  {run.train.r?.includes(i) && <SymbolIcon name="request" label={t.request} />}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </aside>
  );
}
