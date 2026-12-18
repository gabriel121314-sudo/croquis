// Iconos SVG (24x24, trazo con currentColor).
const wrap = (inner, extra = '') =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ${extra}>${inner}</svg>`;

export const ICONS = {
  hand: wrap('<path d="M8 11V5.5a1.5 1.5 0 0 1 3 0V10"/><path d="M11 10V4a1.5 1.5 0 0 1 3 0v6"/><path d="M14 10V5.5a1.5 1.5 0 0 1 3 0V12"/><path d="M17 9.5a1.5 1.5 0 0 1 3 0V14a7 7 0 0 1-7 7h-1a7 7 0 0 1-5.6-2.8L3.6 14.6a1.6 1.6 0 0 1 2.5-2L8 15V11"/>'),
  wall: wrap('<rect x="2.5" y="9.5" width="19" height="5" fill="currentColor" stroke="none"/><path d="M2.5 6v12M21.5 6v12" stroke-width="1.6"/>'),
  eraser: wrap('<path d="M7 21 3 17a2 2 0 0 1 0-2.8L13.2 4a2 2 0 0 1 2.8 0l4.6 4.6a2 2 0 0 1 0 2.8L11 21Z"/><path d="M8.5 9.5 15 16"/><path d="M11 21h10"/>'),
  half: wrap('<rect x="2.5" y="10" width="19" height="5" stroke-width="1.8" fill="currentColor" fill-opacity=".35"/><path d="M2.5 6v13M21.5 6v13" stroke-width="1.6"/><path d="M6 6h12" stroke-dasharray="2 2" stroke-width="1.4"/>'),
  door: wrap('<path d="M2 20h3M19 20h3" stroke-width="3"/><path d="M5 20V6" stroke-width="2.2"/><path d="M5 6a14 14 0 0 1 14 14" stroke-width="1.5"/>'),
  window: wrap('<path d="M2 12h3M19 12h3" stroke-width="5" stroke-linecap="butt"/><rect x="5" y="9.5" width="14" height="5" stroke-width="1.4"/><path d="M5 12h14" stroke-width="1.4"/>'),
  vano: wrap('<path d="M2 12h4M18 12h4" stroke-width="5" stroke-linecap="butt"/><path d="M7.5 12h9" stroke-dasharray="2 2.2" stroke-width="1.6"/>'),
  tape: wrap('<path d="M4 15V9.5A5.5 5.5 0 0 1 9.5 4h1A5.5 5.5 0 0 1 16 9.5V15Z"/><circle cx="10" cy="9.8" r="2.2"/><path d="M4 15h17v4" /><path d="M8 15v3M12 15v2M16 15v3" stroke-width="1.5"/>'),
  rotate: wrap('<rect x="3" y="12" width="12" height="8" stroke-width="2"/><path d="M9 7a7 7 0 0 1 11 5.5"/><path d="m17 10.5 3 3 2.5-3.4"/>'),
  lock: wrap('<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11"/><path d="M12 15v2"/>'),
  text: wrap('<path d="M5 6V4h14v2"/><path d="M12 4v16"/><path d="M9 20h6"/>', 'stroke-width="2.4"'),
  room: wrap('<rect x="3" y="4" width="18" height="16" stroke-width="3.2"/><path d="M8 12h8M12 8v8" stroke-width="1.4"/>'),
  stairs: wrap('<path d="M3 20v-4h4.5v-4H12V8h4.5V4H21v16Z"/>'),
  typeTab: wrap('<rect x="2" y="8" width="20" height="8" stroke-width="2"/>'),
  typeAlb: wrap('<rect x="2" y="7" width="20" height="10" stroke-width="2"/><path d="M5 17l7-10M10 17l7-10M15 17l5-7.2M2 11.3 5 7" stroke-width="1.4"/>'),
  settings: wrap('<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>'),
  undo: wrap('<path d="M9 14 4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-4"/>'),
  redo: wrap('<path d="m15 14 5-5-5-5"/><path d="M20 9H9a5 5 0 0 0 0 10h4"/>'),
  file: wrap('<path d="M6 2.5h8l5 5V21.5H6Z"/><path d="M14 2.5v5h5"/><path d="M12.5 11v6.5M9.5 15l3 3 3-3"/>'),
  fit: wrap('<path d="M3 8V3h5M21 8V3h-5M3 16v5h5M21 16v5h-5"/><rect x="8" y="8" width="8" height="8" rx="1"/>'),
  snapOn: wrap('<path d="M4 20h16"/><path d="M4 20 15 6"/><path d="M10.5 20a6.5 6.5 0 0 0-1.9-4.6"/><circle cx="15" cy="6" r="1.6" fill="currentColor"/>'),
  snapOff: wrap('<path d="M4 20h16"/><path d="M4 20 17 9" stroke-dasharray="2.5 2.5"/><path d="M18 4c-2 1-3 2.5-3 4.5"/>'),
  chevronLeft: wrap('<path d="m15 5-7 7 7 7"/>', 'stroke-width="3"'),
  turnLeft: wrap('<path d="M14 20v-7a4 4 0 0 0-4-4H4"/><path d="m8 5-4 4 4 4"/>', 'stroke-width="2.5"'),
  turnRight: wrap('<path d="M10 20v-7a4 4 0 0 1 4-4h6"/><path d="m16 5 4 4-4 4"/>', 'stroke-width="2.5"'),
  backspace: wrap('<path d="M21 5H9l-6 7 6 7h12a1 1 0 0 0 1-1V6a1 1 0 0 0-1-1Z"/><path d="m12 9 6 6M18 9l-6 6"/>'),
};
