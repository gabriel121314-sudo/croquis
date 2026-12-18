// Medidas estándar (se guardan en el dispositivo) y preferencias de la interfaz.
const KEY = 'croquis.settings.v1';
const PREFS_KEY = 'croquis.prefs.v1';

export const DEFAULTS = {
  wallHeight: 240,   // altura de pared
  halfHeight: 100,   // altura de pared a media altura
  tabique: 7,        // grosor de tabique
  albanileria: 10,   // grosor de albañilería
  doorW: 80, doorH: 200,
  winW: 100, winH: 100,
  vanoW: 80, vanoH: 200,
  cdoorW: 150, cdoorH: 200, // puerta de closet
};

function load(key) {
  try { return JSON.parse(localStorage.getItem(key)) || {}; } catch { return {}; }
}

export const settings = { ...DEFAULTS, ...load(KEY) };
export function saveSettings() { localStorage.setItem(KEY, JSON.stringify(settings)); }

export const prefs = {
  unit: 'cm',          // 'cm' | 'm'
  snapAngle: true,     // ajustar el ángulo de paredes nuevas a múltiplos de 15°
  wallType: 'tabique', // tipo para paredes nuevas: 'tabique' | 'albanileria'
  toolbarHidden: false,
  client: null,        // cliente del croquis actual: { name, date }
  ...load(PREFS_KEY),
};
export function savePrefs() { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); }
