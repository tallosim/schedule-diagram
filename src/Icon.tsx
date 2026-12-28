/** Line icons on a 20 px grid, drawn with the text colour. */
const PATHS = {
  close: 'M5.5 5.5l9 9M14.5 5.5l-9 9',
  left: 'M12 5l-5 5 5 5',
  right: 'M8 5l5 5-5 5',
  swap: 'M6.5 16V4.5M3.5 7.5l3-3 3 3M13.5 4v11.5M10.5 12.5l3 3 3-3',
  plus: 'M10 4.5v11M4.5 10h11',
  minus: 'M4.5 10h11',
  expand: 'M12 4h4v4M8 16H4v-4M16 4l-4.5 4.5M4 16l4.5-4.5',
  search: 'M9 14.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11M13 13l3.5 3.5',
};

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg className="glyph" viewBox="0 0 20 20" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  );
}
