import { useTexts } from '../i18n/index.ts';
import type { Train } from '../shared/types.ts';
import { SYMBOLS, type SymbolName } from './symbols.ts';
import { trainName } from './names.ts';

export function SymbolIcon({ name, label, color }: { name: SymbolName; label: string; color?: string }) {
  const { width, height, path } = SYMBOLS[name];
  return (
    <svg className={`symbol ${name}`} viewBox={`0 0 ${width} ${height}`} role="img" aria-label={label} style={{ color }}>
      <title>{label}</title>
      <path d={path} fill="currentColor" />
    </svg>
  );
}

/** A train's name the way the printed timetable shows it: badges, then number and name. */
export function TrainName({ train }: { train: Train }) {
  const t = useTexts();
  const { type, code, text } = trainName(train);
  return (
    <span className="train-name">
      {type && <SymbolIcon name={type} label={t.types[type]} color={type === 'IR' ? train.color?.[0] : undefined} />}
      {code && (
        <span className="code" style={train.color && { background: train.color[0], color: train.color[1] }}>
          {code}
        </span>
      )}
      {text && <span>{text}</span>}
    </span>
  );
}

/** Who runs the train. */
export function Agency({ train }: { train: Train }) {
  return train.agency ? <span className="agency">{train.agency}</span> : null;
}
