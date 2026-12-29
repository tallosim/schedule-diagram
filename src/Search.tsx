import { useId, useMemo, useRef, useState } from 'react';
import { Icon } from './Icon.tsx';
import { useTexts } from './i18n/index.ts';
import type { Network } from './shared/types.ts';
import { fold } from './time.ts';

export type Hit = { kind: 'line'; id: string } | { kind: 'station'; index: number };

interface Props {
  network: Network;
  label: string;
  /** Leave lines out, for the A and B fields */
  stationsOnly?: boolean;
  /** Shown while the field is not being edited */
  value?: string;
  hideLabel?: boolean;
  autoFocus?: boolean;
  onPick: (hit: Hit) => void;
}

interface Option {
  hit: Hit;
  badge?: string;
  text: string;
  score: number;
}

const LIMIT = 8;

export function Search({ network, label, stationsOnly, value = '', hideLabel, autoFocus, onPick }: Props) {
  const t = useTexts();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState<string | null>(null);
  const [active, setActive] = useState(0);

  const traffic = useMemo(() => {
    const sum = new Map<number, number>();
    for (const l of network.lines) for (const s of l.stations) sum.set(s, (sum.get(s) ?? 0) + l.trains);
    return sum;
  }, [network]);

  const options = useMemo((): Option[] => {
    const q = fold(query ?? '').trim();
    if (!q) return [];
    const rank = (text: string) => {
      const folded = fold(text);
      const at = folded.indexOf(q);
      if (folded === q) return 3;
      return at < 0 ? -1 : at === 0 ? 2 : /[\s–-]/.test(text[at - 1] ?? '') ? 1 : 0;
    };
    const lines: Option[] = stationsOnly
      ? []
      : network.lines
          .map((l) => ({
            hit: { kind: 'line' as const, id: l.id },
            badge: l.ref,
            text: l.name,
            score: fold(l.ref) === q ? 5 : fold(l.ref).startsWith(q) ? 4 : rank(l.name),
          }))
          .filter((o) => o.score >= 0)
          .sort((a, b) => b.score - a.score)
          .slice(0, LIMIT);
    const stations: Option[] = network.stations
      .map((s, index) => ({ hit: { kind: 'station' as const, index }, text: s.name, score: rank(s.name) }))
      .filter((o) => o.score >= 0)
      .sort((a, b) => b.score - a.score || (traffic.get(b.hit.index) ?? 0) - (traffic.get(a.hit.index) ?? 0))
      .slice(0, LIMIT);
    return [...lines, ...stations];
  }, [query, network, stationsOnly, traffic]);

  const choose = (o: Option | undefined) => {
    if (!o) return;
    onPick(o.hit);
    setQuery(null);
    input.current?.blur();
  };
  const open = query !== null && query.trim() !== '';

  return (
    <div className={hideLabel ? 'search big' : 'search'}>
      <label htmlFor={id} className={hideLabel ? 'sr-only' : undefined}>
        {label}
      </label>
      {hideLabel && <Icon name="search" />}
      <input
        ref={input}
        id={id}
        type="text"
        role="combobox"
        autoComplete="off"
        autoFocus={autoFocus}
        spellCheck={false}
        placeholder={hideLabel ? label : undefined}
        aria-expanded={open}
        aria-controls={`${id}-list`}
        aria-activedescendant={open && options[active] ? `${id}-${active}` : undefined}
        value={query ?? value}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(0);
        }}
        onBlur={() => setQuery(null)}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
            e.preventDefault();
            const n = Math.max(1, options.length);
            setActive((a) => (a + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
          } else if (e.key === 'Enter') choose(options[active]);
          else if (e.key === 'Escape') input.current?.blur();
        }}
      />
      {open && (
        <ul id={`${id}-list`} role="listbox" aria-label={label}>
          {options.length === 0 && <li className="none">{t.noMatch}</li>}
          {options.map((o, i) => (
            <li
              key={o.hit.kind === 'line' ? `l${o.hit.id}` : `s${o.hit.index}`}
              id={`${id}-${i}`}
              role="option"
              aria-selected={i === active}
              onPointerEnter={() => setActive(i)}
              // Before the input loses focus and closes the list
              onPointerDown={(e) => {
                e.preventDefault();
                choose(o);
              }}
            >
              {o.badge ? <span className="badge">{o.badge}</span> : <span className="dot" aria-hidden />}
              <span>{o.text}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
