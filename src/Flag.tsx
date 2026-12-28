import type { Lang } from './i18n/index.ts';

/** Drawn, because Windows has no flag emoji. */
export function Flag({ lang }: { lang: Lang }) {
  return (
    <svg className="flag" viewBox="0 0 60 40" aria-hidden="true">
      {lang === 'hu' ? (
        <>
          <path fill="#fff" d="M0 0h60v40H0z" />
          <path fill="#ce2939" d="M0 0h60v13.33H0z" />
          <path fill="#477050" d="M0 26.67h60V40H0z" />
        </>
      ) : (
        <>
          <path fill="#012169" d="M0 0h60v40H0z" />
          <path stroke="#fff" strokeWidth="8" d="M0 0l60 40M60 0L0 40" />
          <path stroke="#c8102e" strokeWidth="3" d="M0 0l60 40M60 0L0 40" />
          <path stroke="#fff" strokeWidth="13" d="M30 0v40M0 20h60" />
          <path stroke="#c8102e" strokeWidth="8" d="M30 0v40M0 20h60" />
        </>
      )}
    </svg>
  );
}
