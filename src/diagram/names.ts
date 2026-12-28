import { BUS, type Train } from '../shared/types.ts';
import type { SymbolName } from './symbols.ts';

export type TrainType = Exclude<SymbolName, 'request'>;

export interface TrainName {
  /** Badge of the train type, where the timetable data says what it is */
  type?: TrainType;
  /** Line code, such as S50, or the 1 and 1A of the TramTrain */
  code?: string;
  /** Number and name */
  text: string;
}

const TYPES: Record<string, TrainType> = {
  // A stopping train like any other
  VESz: 'Sz',
  rj: 'rj', rjx: 'rjx', EC: 'EC', EN: 'EN', ER: 'ER', IC: 'IC', IR: 'IR', Ex: 'Ex', Gy: 'Gy', S: 'S', Sz: 'Sz',
};

/**
 * Splits a train's label into the badges MÁV's timetable shows and the rest. Many trains have only
 * a number, or a type without a badge of its own: those stay plain text.
 */
export function trainName({ label, c }: Pick<Train, 'label' | 'c'>): TrainName {
  const name: TrainName = { text: label };
  if (c === BUS) {
    name.type = 'bus';
    name.text = label.replace(/^Pótló\s*/, '');
  }
  const [first, ...rest] = name.text.split(' ');
  if (/^([SZG]\d+[A-Za-z]?|IR\d+|1A?)$/.test(first)) {
    name.code = first;
    name.text = rest.join(' ');
    // The badge already says IR, so only the line's number follows it.
    if (first.startsWith('IR') && !name.type) {
      name.type = 'IR';
      name.code = first.slice(2);
    }
  } else if (!name.type && TYPES[first]) {
    name.type = TYPES[first];
    name.text = rest.join(' ');
  }
  return name;
}
