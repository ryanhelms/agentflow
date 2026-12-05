/**
 * Console icon. Drawn by the design system's rules for icons (16px grid, 1.5px square-capped strokes).
 * The design system's own Icon has a fixed list that cannot be extended from outside, so the console
 * keeps the extra drawings it needs here.
 */
const PATHS = {
  flow: 'M2 2.5h4v4H2zM10 9.5h4v4h-4zM6 4.5h2v7h2',
  pipeline: 'M1.5 6h4v4h-4zM10.5 2h4v4h-4zM10.5 10h4v4h-4zM5.5 8H8M8 4v8M8 4h2.5M8 12h2.5',
  files: 'M3 1.5h6l4 4v9H3zM9 1.5v4h4',
  plugin: 'M5 1.5v3M11 1.5v3M3 4.5h10v4l-3 3H6l-3-3zM8 11.5v3',
  chat: 'M2 2.5h12v8H8l-3 3v-3H2z',
  layout: 'M2 2.5h12v11H2zM10 2.5v11M2 9.5h8',
  help: 'M2 2h12v12H2zM6.2 6.2a1.8 1.8 0 1 1 2.7 1.5c-.6.4-.9.7-.9 1.5M8 11.3v.4',
  search: 'M7 2.5a4.5 4.5 0 1 0 0 9a4.5 4.5 0 0 0 0-9zM10.5 10.5L14 14',
  undo: 'M6 3L2.5 6.5L6 10M3 6.5h6.5a3.5 3.5 0 0 1 0 7H7',
  redo: 'M10 3l3.5 3.5L10 10M13 6.5H6.5a3.5 3.5 0 0 0 0 7H9',
  pin: 'M5 2h6v5l2 2H3l2-2zM8 9v5',
  x: 'M3.5 3.5l9 9M12.5 3.5l-9 9',
  down: 'M3.5 6L8 10.5L12.5 6',
  up: 'M3.5 10L8 5.5l4.5 4.5',
  right: 'M6 3.5L10.5 8L6 12.5',
  left: 'M10 3.5L5.5 8l4.5 4.5',
  plus: 'M8 3v10M3 8h10',
  minus: 'M3 8h10',
  fit: 'M2 6V2h4M10 2h4v4M14 10v4h-4M6 14H2v-4',
  focus: 'M9.5 2H14v4.5M14 2L9 7M6.5 14H2V9.5M2 14l5-5',
  axes: 'M3 13V2.5M3 2.5L1.2 4.5M3 2.5l1.8 2M3 13h10.5M13.5 13l-2-1.8M13.5 13l-2 1.8',
  play: 'M4.5 2.5v11l9-5.5z',
  stop: 'M3.5 3.5h9v9h-9z',
  copy: 'M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3',
  revert: 'M2.5 3v4h4M3 7a5.5 5.5 0 1 1 1.6 4.4',
  check: 'M2.5 8.5L6 12l7.5-8',
  warn: 'M8 2L1.5 13.5h13zM8 6.5V10M8 11.7v.3',
  bad: 'M2.5 2.5h11v11h-11zM5.5 5.5l5 5M10.5 5.5l-5 5',
  info: 'M2.5 2.5h11v11h-11zM8 7v4M8 4.8v.3',
  pright: 'M2 2.5h12v11H2zM10 2.5v11',
  pbottom: 'M2 2.5h12v11H2zM2 9.5h12',
  theme: 'M8 2a6 6 0 1 0 0 12a6 6 0 0 0 0-12zM8 2v12M8 5h5M8 8h6M8 11h5',
  branch: 'M4.5 2v12M11.5 2v3c0 3-7 2.5-7 6',
  lock: 'M3.5 7.5h9v6h-9zM5.5 7.5V5a2.5 2.5 0 0 1 5 0v2.5',
  bolt: 'M9 1.5L3.5 9H8l-1 5.5L12.5 7H8z',
  send: 'M2 8h10.5M8.5 4l4 4l-4 4',
  grip: 'M5.5 4h.01M5.5 8h.01M5.5 12h.01M10.5 4h.01M10.5 8h.01M10.5 12h.01',
  ext: 'M6 3H3v10h10v-3M9 3h4v4M13 3L7.5 8.5',
  dl: 'M8 2v8M4.5 6.5L8 10l3.5-3.5M2.5 13.5h11',
  up2: 'M8 10V2M4.5 5.5L8 2l3.5 3.5M2.5 13.5h11',
  trash: 'M3 4.5h10M6 4.5v-2h4v2M4.5 4.5l.5 9h6l.5-9',
  term: 'M2 2.5h12v11H2zM4.5 6L7 8l-2.5 2M8.5 10.5h3',
  clock: 'M8 2a6 6 0 1 0 0 12a6 6 0 0 0 0-12zM8 4.5V8l2.5 1.5',
  list: 'M2.5 4h2M6.5 4h7M2.5 8h2M6.5 8h7M2.5 12h2M6.5 12h7',
  code: 'M5.5 4L2 8l3.5 4M10.5 4L14 8l-3.5 4',
  shield: 'M8 1.5l5.5 2V8c0 3-2.5 5-5.5 6.5C5 13 2.5 11 2.5 8V3.500z',
  pulse: 'M1.5 8h3l2-5l3 10l2-5h3',
  sync: 'M2.5 6.5a5.5 5.5 0 0 1 10-2M13 2v3h-3M13.5 9.5a5.5 5.5 0 0 1-10 2M3 14v-3h3',
  merge: 'M4.5 2.5v11M11.5 13.5V9c0-3-7-2-7-6.5',
  dots: 'M3 8h.01M8 8h.01M13 8h.01',
  sliders: 'M2 4.5h7M12 4.5h2M9 2.5v4h3v-4zM2 11.5h2M7 11.5h7M4 9.5v4h3v-4z',
  box: 'M2 5l6-3l6 3v6l-6 3l-6-3zM2 5l6 3l6-3M8 8v6',
  shrink: 'M14 6.5H9.5V2M9.5 6.5L14 2M2 9.5h4.5V14M6.5 9.5L2 14',
  layers: 'M2 5l6-3 6 3-6 3zM2 8.5l6 3 6-3M2 11.5l6 3 6-3',
  book: 'M2.500 2.500h4.500a1.500 1.500 0 0 1 1.500 1.500v9.500a1.500 1.500 0 0 0-1.500-1.500H2.500zM13.500 2.500H9a1.500 1.500 0 0 0-1.500 1.500',
  queue: 'M2.500 3.500h11M2.500 8h11M2.500 12.500h6M11 11l2.500 1.500L11 14',
  seam: 'M2 5.500h4v5H2zM10 5.500h4v5h-4zM6 8h4M8 3v2M8 11v2',
} as const;

export type GlyphName = keyof typeof PATHS;
const HEAVY: Partial<Record<GlyphName, number>> = { grip: 2, dots: 2 };

export function Glyph({ name, size = 16, className }: { name: GlyphName; size?: number; className?: string }) {
  return (
    <svg className={className} width={size} height={size} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={HEAVY[name] || 1.5} strokeLinecap="square" strokeLinejoin="miter" aria-hidden="true" style={{ flex: 'none', display: 'block' }}>
      <path d={PATHS[name]} />
    </svg>
  );
}

export const GLYPHS = Object.keys(PATHS) as GlyphName[];
