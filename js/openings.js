// Puertas, ventanas, vanos y marcas de wincha: todo lo que va pegado a una pared.
//
// Posición de un elemento: `at` = distancia en cm desde la esquina `a` de su pared, y
// `anchor` dice qué parte del elemento está en ese punto: 0 = empieza ahí (hacia b),
// 1 = termina ahí, 0.5 = su centro. Así, si cambia el ancho, el punto medido no se mueve.
import { doc, openW } from './model.js';
import { G, hkey } from './topology.js';
import { sub, dist, clamp } from './geom.js';

export const NAMES = { door: 'Puerta', win: 'Ventana', vano: 'Vano', cdoor: 'Puerta de closet' };

/** Tramo [inicio, fin] que ocupa el elemento sobre su pared. */
export function span(o) {
  const L = G.geo[o.wall].len;
  const w = Math.min(openW(o), L);
  const s = clamp(o.at - o.anchor * w, 0, L - w);
  return [s, s + w];
}

/** Lo que tapan otras paredes en cada punta de una pared: [en a, en b]. */
export function ends(wallId) {
  const w = G.geo[wallId].w, out = [0, 0];
  for (const n of [w.a, w.b]) {
    const r = G.runOf.get(hkey(wallId, n));
    const fwd = n === w.a;
    if (r.hs[0].w === w) out[fwd ? 0 : 1] = Math.max(out[fwd ? 0 : 1], r.r0);
    if (r.hs[r.hs.length - 1].w === w) out[fwd ? 1 : 0] = Math.max(out[fwd ? 1 : 0], r.r1);
  }
  return out;
}

/** Cara que mide solo esta pared (no una pared más larga), del lado que se toca si se puede. */
export function ownRun(w, wp) {
  const runs = [G.runOf.get(hkey(w.id, w.a)), G.runOf.get(hkey(w.id, w.b))];
  if (wp && sideOf(G.geo[w.id], wp) < 0) runs.reverse();
  const own = runs.filter((r) => r.hs.length === 1);
  return own.find((x) => x.inner) || own[0];
}

/** Medida real de una pared sola. */
export function wallLen(w, wp) {
  const r = ownRun(w, wp);
  if (r) return r.len;
  const [a, b] = ends(w.id);
  return Math.round((w.len - a - b) * 10) / 10;
}

/** Espacios libres de una pared: [[inicio, fin], ...] sin contar el elemento `exceptId`. */
function gaps(wallId, exceptId) {
  const used = Object.values(doc.openings)
    .filter((o) => o.wall === wallId && o.id !== exceptId)
    .map(span)
    .sort((p, q) => p[0] - q[0]);
  const out = [];
  const [a, b] = ends(wallId);
  let from = a;
  for (const [s, e] of used) { out.push([from, s]); from = Math.max(from, e); }
  out.push([from, G.geo[wallId].len - b]);
  return out;
}

const EPS = 0.05;

/** Inicio más cercano a `want` donde cabe un elemento de ancho w, o null si no cabe. */
export function freeSpot(wallId, w, want, exceptId) {
  let best = null;
  for (const [s, e] of gaps(wallId, exceptId)) {
    if (e - s < w - EPS) continue;
    const p = clamp(want, s, Math.max(s, e - w));
    if (best === null || Math.abs(p - want) < Math.abs(best - want)) best = p;
  }
  return best;
}

/** Ancho máximo que puede tomar un elemento donde está. */
export function maxWidth(o) {
  const c = (span(o)[0] + span(o)[1]) / 2;
  const g = gaps(o.wall, o.id).find(([s, e]) => c >= s && c <= e);
  return g ? Math.round((g[1] - g[0]) * 10) / 10 : openW(o);
}

/** Posición de un punto respecto de una pared: a lo largo y a lo ancho. */
export function local(g, p) {
  const v = sub(p, g.A);
  return { along: v.x * g.u.x + v.y * g.u.y, perp: v.x * g.n.x + v.y * g.n.y };
}

/** Lado de la pared (+1 / -1) que se está tocando. */
export const sideOf = (g, p) => (local(g, p).perp >= (g.o1 + g.o2) / 2 ? 1 : -1);

export function openingAt(p, tol) {
  let best = null, bd = Infinity;
  for (const o of Object.values(doc.openings)) {
    const g = G.geo[o.wall];
    if (!g) continue;
    const { along, perp } = local(g, p);
    const [s, e] = span(o);
    if (along < s || along > e || perp < g.o1 - tol || perp > g.o2 + tol) continue;
    const d = Math.abs(perp - (g.o1 + g.o2) / 2);
    if (d < bd) { bd = d; best = o; }
  }
  return best;
}

export function markPoint(m) {
  const { a, b } = doc.walls[m.wall], A = doc.nodes[a], B = doc.nodes[b], L = dist(A, B) || 1;
  return { x: A.x + ((B.x - A.x) / L) * m.at, y: A.y + ((B.y - A.y) / L) * m.at };
}

export function markAt(p, tol) {
  let best = null, bd = tol;
  for (const m of Object.values(doc.marks)) {
    if (!G.geo[m.wall]) continue;
    const d = dist(markPoint(m), p);
    if (d < bd) { bd = d; best = m; }
  }
  return best;
}

/**
 * Elemento nuevo para el punto tocado. Si hay una marca de wincha cerca, empieza en la
 * marca y se aleja de la esquina medida. Devuelve { opening, mark } o { error }.
 */
export function draftAt(kind, wp, wall, mark) {
  const o = { id: 'draft', kind, wall: (mark || {}).wall || wall.id, at: 0, anchor: 0.5, w: null, h: null, hinge: 'a', side: 1 };
  const g = G.geo[o.wall];
  let w = openW(o);
  if (kind === 'cdoor') {
    // Si la medida estándar no cabe, se ajusta al espacio que hay
    const x = mark ? mark.at + mark.dir : local(g, wp).along;
    const free = gaps(o.wall).find(([s, e]) => x >= s && x <= e);
    const room = !free ? 0 : !mark ? free[1] - free[0] : mark.dir > 0 ? free[1] - mark.at : mark.at - free[0];
    if (room >= 1 && room < w) w = o.w = Math.floor(room * 10 + 1e-6) / 10;
  }
  o.side = g.roomSide || (mark ? mark.side : sideOf(g, wp));
  if (mark) {
    const s = mark.dir > 0 ? mark.at : mark.at - w;
    const spot = freeSpot(o.wall, w, s);
    if (spot === null || Math.abs(spot - s) > EPS) return { error: `${NAMES[kind]} de ${w} cm: no cabe desde la marca` };
    o.at = mark.at;
    o.anchor = mark.dir > 0 ? 0 : 1;
    o.hinge = mark.dir > 0 ? 'a' : 'b';
    return { opening: o, mark };
  }
  const s = freeSpot(o.wall, w, local(g, wp).along - w / 2);
  if (s === null) return { error: `${NAMES[kind]} de ${w} cm: no cabe en esta pared` };
  o.at = s + w / 2;
  o.hinge = o.at <= g.len / 2 ? 'a' : 'b';
  return { opening: o };
}

/**
 * Cara de la pared desde la que se mide con la wincha: la que se toca, salvo que esa
 * dé hacia afuera y la otra sea el interior de una habitación.
 */
export function runFor(wall, wp) {
  const plus = G.runOf.get(hkey(wall.id, wall.a)), minus = G.runOf.get(hkey(wall.id, wall.b));
  const [mine, other] = sideOf(G.geo[wall.id], wp) > 0 ? [plus, minus] : [minus, plus];
  const run = !mine.inner && other.inner ? other : mine;
  const A = doc.nodes[run.hs[0].from], B = doc.nodes[run.hs[run.hs.length - 1].to];
  // Las puntas son las esquinas que se ven (donde apoya la wincha), no el centro de la otra pared
  const L = dist(A, B), ux = (B.x - A.x) / L, uy = (B.y - A.y) / L;
  const pt = (d) => ({ x: A.x + ux * d, y: A.y + uy * d });
  return { run, full: L, ends: [pt(run.r0), pt(L - run.r1)], len: L - run.r0 - run.r1 };
}

/** Marca a `d` cm del extremo `end` (0 o 1) de una cara. */
export function markOn({ run, full }, end, d) {
  const pos = end === 0 ? run.r0 + d : full - run.r1 - d;
  const fwd = end === 0 ? 1 : -1;
  let acc = 0;
  for (let i = 0; i < run.hs.length; i++) {
    const h = run.hs[i], L = G.geo[h.w.id].len, last = i === run.hs.length - 1;
    const x = pos - acc;
    if (last || (fwd > 0 ? x < L - EPS : x <= L + EPS)) {
      const same = h.from === h.w.a;
      return {
        wall: h.w.id, d,
        at: clamp(same ? x : L - x, 0, L),
        dir: same ? fwd : -fwd,
        side: same ? 1 : -1,
      };
    }
    acc += L;
  }
  return null;
}
