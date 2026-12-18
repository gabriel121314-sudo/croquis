import { prefs } from './settings.js';

const nf = (v, d) => v.toLocaleString('es-CL', { minimumFractionDigits: d, maximumFractionDigits: d });

/** Largo para mostrar en el croquis, según la unidad elegida. Entrada en cm. */
export function fmtLen(cm) {
  if (prefs.unit === 'm') return nf(cm / 100, 2) + ' m';
  const r = Math.round(cm * 10) / 10;
  return Number.isInteger(r) ? nf(r, 0) : nf(r, 1);
}

/** Área en m² (entrada en cm²). */
export const fmtArea = (cm2) => nf((cm2 + 0.01) / 10000, 2) + ' m²';

/** Convierte lo que escribió el usuario ("230", "230,5") a número. */
export function parseNum(s) {
  if (s == null) return NaN;
  const t = String(s).trim().replace(',', '.');
  if (t === '' || t === '.') return NaN;
  return Number(t);
}
