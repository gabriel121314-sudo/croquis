// Ubica el nombre y los m² de cada espacio sin tapar medidas, paredes ni símbolos: prueba
// varias posiciones, el nombre en más de una línea y, si el espacio es muy chico, letra menor.
import { pointInPoly, roomCenter } from './rooms.js';
import { cross, sub } from './geom.js';

const hit = (p, q) => p.x0 < q.x1 && p.x1 > q.x0 && p.y0 < q.y1 && p.y1 > q.y0;

/** Caja recta que ocupa un texto centrado en p, girado ang grados. */
export function textBox(p, text, fs, ang = 0, bold = 0.58) {
  const a = (ang * Math.PI) / 180, c = Math.abs(Math.cos(a)), s = Math.abs(Math.sin(a));
  const w = text.length * fs * bold + fs * 0.3, h = fs * 1.1;
  const rx = (w * c + h * s) / 2, ry = (w * s + h * c) / 2;
  return { x0: p.x - rx, x1: p.x + rx, y0: p.y - ry, y1: p.y + ry };
}

/** Caja recta que contiene una lista de puntos. */
export const boxOf = (P) => ({
  x0: Math.min(...P.map((p) => p.x)), x1: Math.max(...P.map((p) => p.x)),
  y0: Math.min(...P.map((p) => p.y)), y1: Math.max(...P.map((p) => p.y)),
});

function inside(box, poly) {
  const C = [{ x: box.x0, y: box.y0 }, { x: box.x1, y: box.y0 }, { x: box.x1, y: box.y1 }, { x: box.x0, y: box.y1 }];
  if (!C.every((p) => pointInPoly(p, poly))) return false;
  const side = (o, a, b) => cross(sub(a, o), sub(b, o));
  return !poly.some((p, i) => {
    const q = poly[(i + 1) % poly.length];
    return C.some((a, k) => {
      const b = C[(k + 1) % 4];
      return side(p, q, a) * side(p, q, b) < 0 && side(a, b, p) * side(a, b, q) < 0;
    });
  });
}

/** Reparte las palabras en n líneas, lo más parejas posible. */
function breakLines(words, n) {
  if (n === 1) return [words.join(' ')];
  let best = null;
  for (let i = 1; i <= words.length - n + 1; i++) {
    const L = [words.slice(0, i).join(' '), ...breakLines(words.slice(i), n - 1)];
    const size = Math.max(...L.map((x) => x.length));
    if (!best || size < best.size) best = { L, size };
  }
  return best.L;
}

const SCALES = [1, 0.85, 0.7, 0.55, 0.42];

/**
 * Devuelve las líneas a escribir: [{ text, x, y, fs, area }].
 * hard = cajas que nunca se tapan (medidas, paredes); soft = las que conviene evitar.
 */
export function placeName(poly, name, area, fs, hard, soft) {
  const words = name.split(/\s+/).filter(Boolean);
  const zone = boxOf(poly), c0 = roomCenter(poly);
  const near = hard.filter((b) => hit(b, zone)), avoid = near.concat(soft.filter((b) => hit(b, zone)));

  // Posiciones posibles, de la más cercana al centro a la más lejana
  const N = 11, spots = [c0];
  for (let i = 1; i < N; i++) for (let j = 1; j < N; j++) spots.push({ x: zone.x0 + ((zone.x1 - zone.x0) * i) / N, y: zone.y0 + ((zone.y1 - zone.y0) * j) / N });
  const far = (p) => Math.hypot(p.x - c0.x, p.y - c0.y);
  spots.sort((p, q) => far(p) - far(q));

  const block = (s, n) => {
    const L = words.length ? breakLines(words, n) : [];
    const nf = fs * 1.2 * s, af = fs * s;
    const w = Math.max(area.length * af * 0.56, ...L.map((t) => t.length * nf * 0.62)) + fs * 0.2;
    return { L, nf, af, w, h: L.length * nf * 1.1 + af * 1.15 };
  };
  const lay = (b, p) => {
    let y = p.y - b.h / 2;
    const out = b.L.map((text) => { y += b.nf * 1.1; return { text, x: p.x, y: y - b.nf * 0.55, fs: b.nf }; });
    out.push({ text: area, x: p.x, y: y + b.af * 0.6, fs: b.af, area: true });
    return out;
  };
  const maxLines = Math.max(1, Math.min(words.length, 5));
  const search = (s, boxes) => {
    let best = null;
    for (let n = 1; n <= maxLines; n++) {
      const b = block(s, n);
      for (const p of spots) {
        const cost = far(p) / fs + n * 1.5;
        if (best && cost >= best.cost) break;
        const box = { x0: p.x - b.w / 2, x1: p.x + b.w / 2, y0: p.y - b.h / 2, y1: p.y + b.h / 2 };
        if (boxes.some((q) => hit(q, box)) || !inside(box, poly)) continue;
        best = { cost, b, p };
        break;
      }
    }
    return best && lay(best.b, best.p);
  };
  for (const s of SCALES.slice(0, 3)) { const r = search(s, avoid); if (r) return r; }
  for (const s of SCALES) { const r = search(s, near); if (r) return r; }
  return lay(block(SCALES[SCALES.length - 1], maxLines), c0);
}
