import { useTexts } from '../i18n/index.ts';
import type { Section } from '../route/section.ts';
import type { Station } from '../shared/types.ts';
import { clock } from '../time.ts';
import type { Run } from './runs.ts';
import { SymbolIcon, TrainName } from './TrainName.tsx';

interface Props {
  run: Run;
  section: Section;
  stations: Station[];
  onClose: () => void;
}

/** Every stop of one train, also those outside the section. */
export function TrainDetails({ run, section, stations, onClose }: Props) {
  const t = useTexts();
  const inside = new Set(section.stations);
  const stops = run.train.t.flatMap((time, i) => (time === 0 ? [] : [{ i, station: run.path.s[i], time }]));
  return (
    <aside className="details" aria-label={run.train.label}>
      <header>
        <div>
          <h3>
            <i className={`key c${run.train.c}`} />
            <TrainName train={run.train} />
          </h3>
          <p>
            → {run.train.to} · {t.categories[run.train.c]}
            {run.offset !== 0 && ` · ${t.previousDayTrain}`}
          </p>
        </div>
        <button type="button" className="icon" aria-label={t.close} onClick={onClose}>
          ×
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
    </aside>
  );
}
