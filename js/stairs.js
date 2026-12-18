// Escaleras: rectángulos simples, sin grosor de pared. `floor` = true descuenta su área del
// piso; la pared que tapan se descuenta siempre (calc.js).
// Dos o más escaleras que se tocan quedan unidas (mismo `group`) y se mueven juntas,
// para armar escaleras en L o en U.
import { doc, newId } from './model.js';
import { G } from './topology.js';

const EPS = 0.06;
export const stairList = () => Object.values(doc.stairs);
export const groupOf = (s) => (s.group ? stairList().filter((o) => o.group === s.group) : [s]);
export const stairCenter = (s) => ({ x: s.x + s.w / 2, y: s.y + s.h / 2 });

export function addStair(x, y, w, h, floor = false) {
  const id = newId('s');
  doc.stairs[id] = { id, x, y, w, h, floor, group: null };
  return id;
}

export function stairAt(p) {
  return stairList().reverse().find((s) => p.x >= s.x && p.x <= s.x + s.w && p.y >= s.y && p.y <= s.y + s.h) || null;
}

/** Se tocan por un lado (no solo en la punta). */
function touch(p, q) {
  const ox = Math.min(p.x + p.w, q.x + q.w) - Math.max(p.x, q.x);
  const oy = Math.min(p.y + p.h, q.y + q.h) - Math.max(p.y, q.y);
  return (Math.abs(ox) < EPS && oy > 1) || (Math.abs(oy) < EPS && ox > 1);
}

/** Une en un mismo grupo las escaleras de `list` que se tocan; las demás quedan sueltas. */
function regroup(list) {
  const left = new Set(list);
  while (left.size) {
    const part = [left.values().next().value];
    left.delete(part[0]);
    for (let i = 0; i < part.length; i++) for (const o of left) if (touch(part[i], o)) { left.delete(o); part.push(o); }
    const group = part.length > 1 ? newId('g') : null;
    for (const s of part) s.group = group;
  }
}

/** Une la escalera con las que quedó tocando. Devuelve true si se unió a alguna nueva. */
export function joinTouching(s) {
  const mine = groupOf(s);
  const others = stairList().filter((o) => !mine.includes(o) && mine.some((m) => touch(m, o)));
  if (!others.length) return false;
  const all = new Set([...mine, ...others.flatMap(groupOf)]);
  const group = newId('g');
  for (const o of all) o.group = group;
  if ([...all].some((o) => o.fixed)) for (const o of all) o.fixed = true;
  return true;
}

export function separate(s) {
  const rest = groupOf(s).filter((o) => o !== s);
  s.group = null;
  regroup(rest);
}

export function deleteStair(s) {
  separate(s);
  delete doc.stairs[s.id];
}

/** Cambia las medidas. Lo que está unido a su derecha o abajo se corre para seguir unido. */
export function resizeStair(s, w, h) {
  const R = s.x + s.w, B = s.y + s.h;
  for (const o of groupOf(s)) {
    if (o === s) continue;
    if (o.x >= R - EPS) o.x += w - s.w;
    if (o.y >= B - EPS) o.y += h - s.h;
  }
  s.w = w;
  s.h = h;
  if (s.group) regroup(groupOf(s));
}

/** Gira 90° alrededor de un punto. */
export function turnStair(s, c) {
  const m = stairCenter(s), x = c.x - (m.y - c.y), y = c.y + (m.x - c.x);
  [s.w, s.h] = [s.h, s.w];
  s.x = x - s.w / 2;
  s.y = y - s.h / 2;
}

/** Imán: corrección { x, y } para pegar las escaleras que se mueven a otra o a una pared. */
export function snapStairs(list, tol) {
  const best = { x: 0, y: 0 }, bd = { x: tol, y: tol };
  // Compara los bordes de s con un borde ajeno en el eje k, que va de a hasta b en el otro eje
  const test = (s, k, value, a, b) => {
    const size = k === 'x' ? 'w' : 'h', o = k === 'x' ? 'y' : 'x', os = k === 'x' ? 'h' : 'w';
    if (s[o] > b + tol || s[o] + s[os] < a - tol) return;
    for (const edge of [s[k], s[k] + s[size]]) {
      const d = value - edge;
      if (Math.abs(d) < bd[k]) { bd[k] = Math.abs(d); best[k] = d; }
    }
  };
  for (const s of list) {
    for (const q of stairList()) {
      if (list.includes(q)) continue;
      for (const v of [q.x, q.x + q.w]) test(s, 'x', v, q.y, q.y + q.h);
      for (const v of [q.y, q.y + q.h]) test(s, 'y', v, q.x, q.x + q.w);
    }
    for (const g of Object.values(G.geo)) {
      const k = Math.abs(g.u.x) < 1e-4 ? 'x' : Math.abs(g.u.y) < 1e-4 ? 'y' : null;
      if (!k) continue;
      const o = k === 'x' ? 'y' : 'x', a = Math.min(g.A[o], g.B[o]), b = Math.max(g.A[o], g.B[o]);
      for (const off of [g.o1, g.o2]) test(s, k, g.A[k] + g.n[k] * off, a, b);
    }
  }
  return best;
}
