import type { ReactNode, SVGProps } from 'react';

function Icon({ children, ...rest }: SVGProps<SVGSVGElement> & { children: ReactNode }) {
  return (
    <svg
      width="16"
      height="16"
      viewBox="0 0 16 16"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      focusable="false"
      {...rest}
    >
      {children}
    </svg>
  );
}

export const Icons = {
  lock: () => (
    <Icon>
      <rect x="3.5" y="7" width="9" height="6.5" rx="1" />
      <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
    </Icon>
  ),
  history: () => (
    <Icon>
      <path d="M2.5 8a5.5 5.5 0 1 0 1.6-3.9" />
      <path d="M2.5 2.5v2.5H5M8 5v3l2 1.5" />
    </Icon>
  ),
  save: () => (
    <Icon>
      <path d="M3 2.5h8l2.5 2.5v8.5h-11z" />
      <path d="M5.5 2.5v3h5v-3M5 13.5V9.5h6v4" />
    </Icon>
  ),
  columns: () => (
    <Icon>
      <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
      <path d="M6 2.5v11M10 2.5v11" />
    </Icon>
  ),
  filter: () => (
    <Icon>
      <path d="M2.5 3h11l-4.25 5v4.5l-2.5 1V8z" />
    </Icon>
  ),
  autosize: () => (
    <Icon>
      <path d="M2 8h12M4.5 5.5 2 8l2.5 2.5M11.5 5.5 14 8l-2.5 2.5" />
    </Icon>
  ),
  fit: () => (
    <Icon>
      <path d="M2 3v10M14 3v10M5 8h6M7 6 5 8l2 2M9 6l2 2-2 2" />
    </Icon>
  ),
  reset: () => (
    <Icon>
      <path d="M3 3v3.5h3.5" />
      <path d="M3.4 6.5A5 5 0 1 1 3 9.5" />
    </Icon>
  ),
  download: () => (
    <Icon>
      <path d="M8 2.5v7.5M5 7l3 3 3-3M3 12.5h10" />
    </Icon>
  ),
  bold: () => (
    <Icon strokeWidth="1.8">
      <path d="M5 3h4a2.5 2.5 0 0 1 0 5H5zM5 8h4.75a2.5 2.5 0 0 1 0 5H5z" />
    </Icon>
  ),
  italic: () => (
    <Icon>
      <path d="M7 3h5M4 13h5M9.5 3 6.5 13" />
    </Icon>
  ),
  alignLeft: () => (
    <Icon>
      <path d="M2.5 4h11M2.5 8h7M2.5 12h9" />
    </Icon>
  ),
  alignCenter: () => (
    <Icon>
      <path d="M2.5 4h11M4.5 8h7M3.5 12h9" />
    </Icon>
  ),
  alignRight: () => (
    <Icon>
      <path d="M2.5 4h11M6.5 8h7M4.5 12h9" />
    </Icon>
  ),
  clearFormat: () => (
    <Icon>
      <path d="M4 3h8M8 3 6 13M3 13.5l10-10" />
    </Icon>
  ),
  search: () => (
    <Icon>
      <circle cx="7" cy="7" r="4.25" />
      <path d="m10.25 10.25 3.25 3.25" />
    </Icon>
  ),
  close: () => (
    <Icon>
      <path d="m4 4 8 8M12 4l-8 8" />
    </Icon>
  ),
  plus: () => (
    <Icon>
      <path d="M8 3v10M3 8h10" />
    </Icon>
  ),
  trash: () => (
    <Icon>
      <path d="M2.5 4.5h11M6.5 4.5V3h3v1.5M4 4.5l.75 9h6.5l.75-9M6.75 7v4.5M9.25 7v4.5" />
    </Icon>
  ),
  undo: () => (
    <Icon>
      <path d="M5.5 3.5 2.5 6.5l3 3" />
      <path d="M2.5 6.5h7a3.5 3.5 0 0 1 0 7H7" />
    </Icon>
  ),
  redo: () => (
    <Icon>
      <path d="m10.5 3.5 3 3-3 3" />
      <path d="M13.5 6.5h-7a3.5 3.5 0 0 0 0 7H9" />
    </Icon>
  ),
  pencil: () => (
    <Icon>
      <path d="M10.5 2.5 13.5 5.5 5.5 13.5H2.5v-3z" />
      <path d="m9 4 3 3" />
    </Icon>
  ),
  /** A window with a top bar: the main toolbar. */
  layout: () => (
    <Icon>
      <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
      <path d="M2 6h12" />
    </Icon>
  ),
  brush: () => (
    <Icon>
      <path d="M13.5 2.5 8 8" />
      <path d="M8.5 9.5a2.5 2.5 0 0 0-3.5-1C3.5 9.5 4.5 12 2.5 13.5c2.5.5 5.5 0 6.5-1.5a2.2 2.2 0 0 0-.5-2.5z" />
      <path d="m7 7 2 2" />
    </Icon>
  ),
  sliders: () => (
    <Icon>
      <path d="M3 4.5h6M12 4.5h1M3 11.5h1M7 11.5h6" />
      <circle cx="10.5" cy="4.5" r="1.5" />
      <circle cx="5.5" cy="11.5" r="1.5" />
    </Icon>
  ),
  chevronDown: () => (
    <Icon width="12" height="12">
      <path d="m4.5 6.5 3.5 3.5 3.5-3.5" />
    </Icon>
  ),
  chevronLeft: () => (
    <Icon>
      <path d="M10 3.5 5.5 8l4.5 4.5" />
    </Icon>
  ),
  chevronRight: () => (
    <Icon>
      <path d="M6 3.5 10.5 8 6 12.5" />
    </Icon>
  ),
  check: () => (
    <Icon width="14" height="14">
      <path d="m3.5 8.5 3 3 6-7" />
    </Icon>
  ),
  more: () => (
    <Icon>
      <circle cx="8" cy="3.5" r="0.6" fill="currentColor" />
      <circle cx="8" cy="8" r="0.6" fill="currentColor" />
      <circle cx="8" cy="12.5" r="0.6" fill="currentColor" />
    </Icon>
  ),
  underline: () => (
    <Icon>
      <path d="M4.5 2.5V7a3.5 3.5 0 0 0 7 0V2.5" />
      <path d="M3.5 13.5h9" />
    </Icon>
  ),
  /** Text color: the letter A; the toolbar draws the color bar under it. */
  textColor: () => (
    <Icon>
      <path d="m4.5 11 3.5-8.5 3.5 8.5" />
      <path d="M5.7 8h4.6" />
    </Icon>
  ),
  /** Fill color: a paint bucket; the toolbar draws the color bar under it. */
  fill: () => (
    <Icon>
      <path d="m7 2 5 5-4.5 4.5a1.4 1.4 0 0 1-2 0L2.5 8.5a1.4 1.4 0 0 1 0-2z" />
      <path d="M2.5 7.5h8.5" />
      <path d="M13.5 9.5s1 1.3 1 2a1 1 0 0 1-2 0c0-.7 1-2 1-2z" />
    </Icon>
  ),
  border: () => (
    <Icon>
      <rect x="2.5" y="2.5" width="11" height="11" rx="1" strokeDasharray="2 2" />
    </Icon>
  ),
  dollar: () => (
    <Icon>
      <path d="M8 1.5v13" />
      <path d="M11 4.5C10.5 3.5 9.4 3 8 3 6.3 3 5 3.9 5 5.2c0 3.3 6 1.6 6 5 0 1.4-1.3 2.3-3 2.3-1.6 0-2.7-.6-3.2-1.7" />
    </Icon>
  ),
  percent: () => (
    <Icon>
      <path d="m12.5 3.5-9 9" />
      <circle cx="4.5" cy="4.5" r="1.5" />
      <circle cx="11.5" cy="11.5" r="1.5" />
    </Icon>
  ),
  hash: () => (
    <Icon>
      <path d="M6.5 2.5 5 13.5M11 2.5 9.5 13.5M2.5 6h11M2 10h11" />
    </Icon>
  ),
  decimalsLess: () => (
    <Icon>
      <path d="M2 12.5h.01" strokeWidth="2.2" />
      <path d="M6.5 4.5h3a1.5 1.5 0 0 1 1.5 1.5v4a1.5 1.5 0 0 1-1.5 1.5h0A1.5 1.5 0 0 1 8 10V6a1.5 1.5 0 0 1 1.5-1.5" />
      <path d="M14.5 13.5H10m0 0 1.5-1.5M10 13.5l1.5 1.5" />
    </Icon>
  ),
  decimalsMore: () => (
    <Icon>
      <path d="M2 10.5h.01" strokeWidth="2.2" />
      <rect x="4.5" y="2.5" width="3" height="8" rx="1.5" />
      <rect x="9.5" y="2.5" width="3" height="8" rx="1.5" />
      <path d="M9.5 14h5m0 0L13 12.5m1.5 1.5L13 15.5" />
    </Icon>
  ),
  layers: () => (
    <Icon>
      <path d="m8 2 6 3-6 3-6-3z" />
      <path d="m2 8 6 3 6-3" />
      <path d="m2 11 6 3 6-3" />
    </Icon>
  ),
  wand: () => (
    <Icon>
      <path d="m2.5 13.5 8-8" />
      <path d="m9 4 3 3" />
      <path d="M12.5 1.5v2M11.5 2.5h2M14 5.5v1.5M13.25 6.25h1.5M5 1.75v1.5M4.25 2.5h1.5" />
    </Icon>
  ),
  /** Sign colors: a function box. */
  func: () => (
    <Icon>
      <rect x="2" y="2" width="12" height="12" rx="1.5" />
      <path d="M9.8 4.8C8.4 4.5 7.6 5 7.4 6.4L6.6 11.2" />
      <path d="M5.5 7.5h4" />
    </Icon>
  ),
  /** Format target: cells. */
  table: () => (
    <Icon>
      <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
      <path d="M2 6.5h12M6 6.5v7" />
    </Icon>
  ),
  /** Format target: column header. */
  header: () => (
    <Icon>
      <rect x="2" y="2.5" width="12" height="11" rx="1.5" />
      <path d="M2 6.5h12" />
      <path d="M2.75 3.25h10.5v2.5H2.75z" fill="currentColor" stroke="none" />
    </Icon>
  ),
  /** Selected columns. */
  pointer: () => (
    <Icon>
      <path d="M2.5 9.5v-6a1 1 0 0 1 1-1h6" />
      <path d="m7 7 7 2.6-3 1.3-1.3 3z" />
    </Icon>
  ),
};
