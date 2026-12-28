import { useTexts } from '../i18n/index.ts';
import type { Section } from '../route/section.ts';
import type { Station } from '../shared/types.ts';
import { clock } from '../time.ts';
import type { Run } from './runs.ts';
import { TrainName } from './TrainName.tsx';

interface Props {
  runs: Run[];
  section: Section;
  stations: Station[];
  selected: string | null;
  onSelect: (key: string) => void;
}

/** The diagram's data as a table: when each train enters and leaves the section. */
export function TrainList({ runs, section, stations, selected, onSelect }: Props) {
  const t = useTexts();
  const name = (at: number) => stations[section.stations[at]].name;
  return (
    <div className="list">
      <table>
        <thead>
          <tr>
            <th scope="col">{t.train}</th>
            <th scope="col">{t.departure}</th>
            <th scope="col">{t.arrival}</th>
            <th scope="col">{t.destination}</th>
          </tr>
        </thead>
        <tbody>
          {runs.map((r) => {
            // Where it stops, not where it happens to cross the end of the section
            const stops = r.pieces.flat().filter((p) => p.stop);
            const [first, last] = [stops[0] ?? r.pieces[0][0], stops.at(-1) ?? r.pieces.at(-1)!.at(-1)!];
            return (
              <tr key={r.key} aria-selected={r.key === selected}>
                <th scope="row">
                  <button type="button" onClick={() => onSelect(r.key)}>
                    <i className={`key c${r.train.c}`} />
                    <TrainName train={r.train} />
                  </button>
                </th>
                <td>
                  <b>{clock(first.dep)}</b> {name(first.at)}
                </td>
                <td>
                  <b>{clock(last.arr)}</b> {name(last.at)}
                </td>
                <td>{r.train.to}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
