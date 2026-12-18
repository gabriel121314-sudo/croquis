// Cambiar el largo de una pared ya dibujada sin que la habitación se abra.
//
// Una esquina queda fija y la otra se desplaza a lo largo de la pared. Lo que está unido
// a la esquina que se mueve la acompaña:
//  - lo que cuelga de ella sin cerrar nada se traslada igual (no cambia de medida),
//  - una pared que cierra la habitación cambia su largo o su ángulo,
//  - una pared recta cortada por otras sigue siendo recta.
import { doc, wallList, wallsAt, attachedTo, openW, keepInside } from './model.js';
import { G, hkey, rebuild } from './topology.js';
import { ends, ownRun, wallLen, sideOf, span, freeSpot } from './openings.js';
import { dist, sub, add, mul, norm, cross } from './geom.js';

const dot = (p, q) => p.x * q.x + p.y * q.y;
const far = (w, n) => (w.a === n ? w.b : w.a);

/**
 * Qué se puede medir al tocar una pared: el tramo solo y, si la pared está cortada por
 * otras, también la pared completa. Cada opción: { walls, ends: [esquina, esquina], key, len }.
 */
export function choices(w, wp) {
  const run = ownRun(w, wp);
  const tramo = { walls: [w.id], ends: [w.a, w.b], key: run && hkey(w.id, run.hs[0].from), len: wallLen(w, wp) };
  const runs = [G.runOf.get(hkey(w.id, w.a)), G.runOf.get(hkey(w.id, w.b))];
  if (wp && sideOf(G.geo[w.id], wp) < 0) runs.reverse();
  const r = runs.find((x) => x.hs.length > 1 && x.inner) || runs.find((x) => x.hs.length > 1);
  if (!r) return { tramo, full: null, touched: 'tramo' };
  const first = r.hs[0], last = r.hs[r.hs.length - 1];
  const full = { walls: r.hs.map((h) => h.w.id), ends: [first.from, last.to], key: hkey(first.w.id, first.from), len: r.len };
  return { tramo, full, touched: runs[0] === r ? 'full' : 'tramo' };
}

/** Lo que tapan otras paredes en las dos puntas de lo elegido. */
function hidden(sel) {
  const r = sel.key && G.runOf.get(sel.key);
  if (r) return r.r0 + r.r1;
  const [a, b] = ends(sel.walls[0]);
  return a + b;
}
const realLen = (sel) => sel.walls.reduce((s, id) => s + G.geo[id].len, 0) - hidden(sel);

// ---------- Copia de posiciones (para mostrar el cambio antes de aplicarlo) ----------
export function takeState() {
  const pick = (o, ks) => Object.values(o).map((e) => [e, ks.map((k) => e[k])]);
  return [[['x', 'y'], pick(doc.nodes, ['x', 'y'])], [['len'], pick(doc.walls, ['len'])],
    [['at'], pick(doc.openings, ['at'])], [['at'], pick(doc.marks, ['at'])]];
}
export function putState(state) {
  for (const [ks, list] of state) for (const [e, vs] of list) ks.forEach((k, i) => { e[k] = vs[i]; });
}

// ---------- Desplazamiento de esquinas ----------
/** Paredes rectas formadas por varios tramos: listas ordenadas de esquinas. */
function straightChains() {
  const out = [], seen = new Set();
  const nextOf = (w, n) => {
    const d = norm(sub(doc.nodes[far(w, n)], doc.nodes[n]));
    return wallsAt(n).find((o) => o !== w && dot(d, norm(sub(doc.nodes[far(o, n)], doc.nodes[n]))) < -0.9998);
  };
  for (const w of wallList()) {
    if (seen.has(w.id)) continue;
    seen.add(w.id);
    const nodes = [w.a, w.b];
    for (const atEnd of [true, false]) {
      let cur = w, n = atEnd ? w.b : w.a, o;
      while ((o = nextOf(cur, n)) && !seen.has(o.id)) {
        seen.add(o.id);
        n = far(o, n);
        if (atEnd) nodes.push(n); else nodes.unshift(n);
        cur = o;
      }
    }
    if (nodes.length > 2) out.push(nodes);
  }
  return out;
}

/** Esquinas conectadas a `start` sin pasar por la pared `skip`. */
function reach(start, skip) {
  const seen = new Set([start]), queue = [start];
  while (queue.length) {
    const n = queue.pop();
    for (const w of wallsAt(n)) {
      const m = far(w, n);
      if (w.id !== skip && !seen.has(m)) { seen.add(m); queue.push(m); }
    }
  }
  return seen;
}

/**
 * Cuánto se mueve cada esquina si P se desplaza d y F no se mueve. null si F se movería.
 * whole: la pared vecina se mueve entera (conserva su ángulo) en vez de inclinarse.
 */
function displacements(F, P, d, edited, whole) {
  const disp = new Map([[P, d]]), queue = [P];
  const chains = new Set(straightChains());
  let clash = false;
  const set = (n, v) => {
    if (n === F) { if (Math.hypot(v.x, v.y) > 0.01) clash = true; return; }
    if (!disp.has(n)) { disp.set(n, v); queue.push(n); }
  };
  const spread = () => {
    while (queue.length) {
      const n = queue.pop(), v = disp.get(n);
      // Lo que cuelga de esta esquina va con ella
      for (const w of wallsAt(n)) {
        if (edited.includes(w.id)) continue;
        const side = reach(far(w, n), w.id);
        if (!side.has(n) && !side.has(F)) side.forEach((m) => set(m, v));
      }
    }
  };
  // Una pared recta empujada desde un punto intermedio se mueve entera
  const push = () => {
    for (const c of [...chains]) {
      const u = norm(sub(doc.nodes[c[c.length - 1]], doc.nodes[c[0]]));
      const n = c.slice(1, -1).find((m) => disp.has(m) && Math.abs(cross(u, disp.get(m))) > 0.02 * Math.hypot(disp.get(m).x, disp.get(m).y));
      if (!n) continue;
      chains.delete(c);
      c.forEach((m) => set(m, disp.get(n)));
      return true;
    }
    return false;
  };
  if (whole) {
    for (const w of wallsAt(P)) {
      const u = norm(sub(doc.nodes[far(w, P)], doc.nodes[P]));
      if (edited.includes(w.id) || Math.abs(cross(u, norm(d))) < 0.02) continue;
      const c = [...chains].find((x) => x.some((n, i) => [n, x[i + 1]].includes(w.a) && [n, x[i + 1]].includes(w.b)));
      (c || [w.a, w.b]).forEach((m) => set(m, d));
    }
  }
  do spread(); while (push());
  // Una pared recta a la que se le mueve una punta se inclina entera, sin quebrarse
  for (let again = true; again;) {
    again = false;
    for (const c of [...chains]) {
      const a = c[0], b = c[c.length - 1];
      if (!disp.has(a) && !disp.has(b)) continue;
      chains.delete(c);
      again = true;
      const zero = { x: 0, y: 0 }, A = doc.nodes[a], B = doc.nodes[b];
      const u = norm(sub(B, A)), n = { x: -u.y, y: u.x };
      const da = disp.get(a) || zero, db = disp.get(b) || zero;
      const s0 = dot(da, u), s1 = dist(A, B) + dot(db, u), p0 = dot(da, n), p1 = dot(db, n);
      for (const m of c.slice(1, -1)) {
        const t = (dot(sub(doc.nodes[m], A), u) - s0) / (s1 - s0);
        const p = p0 + (p1 - p0) * t;
        if (Math.abs(p) > 1e-6) set(m, mul(n, p));
      }
      spread();
    }
  }
  return clash ? null : disp;
}

/** ¿Alguna esquina o pared fijada cambiaría con este movimiento? */
const hitsLock = (disp) => [...disp.keys()].some((n) => doc.nodes[n].fixed) || wallList().some((w) => w.fixed && (disp.has(w.a) || disp.has(w.b)));

/** Para cada punta de lo elegido: ¿se puede mover? */
export function movable(sel) {
  return [0, 1].map((i) => {
    const P = sel.ends[i], F = sel.ends[1 - i];
    const disp = displacements(F, P, mul(norm(sub(doc.nodes[P], doc.nodes[F])), 5), sel.walls);
    return !!disp && !hitsLock(disp);
  });
}

/** ¿Se puede elegir entre inclinar la pared vecina y moverla entera? (si cuelga suelta, siempre va entera) */
export function canChooseShift(sel, fixed) {
  const F = sel.ends[fixed], P = sel.ends[1 - fixed], d = mul(norm(sub(doc.nodes[P], doc.nodes[F])), 5);
  const bend = displacements(F, P, d, sel.walls), whole = displacements(F, P, d, sel.walls, true);
  return !!bend && !!whole && !hitsLock(whole) && bend.size !== whole.size;
}

// ---------- Aplicar ----------
const crossing = (p, q) => {
  const ids = [p.a, p.b];
  if (ids.includes(q.a) || ids.includes(q.b)) return false;
  const [A, B, C, D] = [p.a, p.b, q.a, q.b].map((n) => doc.nodes[n]);
  const s = (O, U, V) => cross(sub(U, O), sub(V, O));
  return s(A, B, C) * s(A, B, D) < -1e-6 && s(C, D, A) * s(C, D, B) < -1e-6;
};
function crossings() {
  const ws = wallList(), out = new Set();
  ws.forEach((p, i) => ws.slice(i + 1).forEach((q) => { if (crossing(p, q)) out.add(p.id + '|' + q.id); }));
  return out;
}

/**
 * Deja lo elegido con la medida visible `target`, sin mover su punta `fixed` (0 o 1).
 * Devuelve null si resultó, o el motivo por el que no se puede (hay que llamar a putState).
 */
export function applyLength(sel, fixed, target, whole) {
  const F = sel.ends[fixed], P = sel.ends[1 - fixed];
  const state = takeState();
  const before = crossings(), spaces = G.faces.filter((f) => f.inner).length;
  const len0 = new Map(wallList().map((w) => [w.id, dist(doc.nodes[w.a], doc.nodes[w.b])]));
  const u = norm(sub(doc.nodes[P], doc.nodes[F]));
  const NO_ROOM = 'Con esa medida topa con otra pared';
  let move = target - realLen(sel);
  let disp;

  // Se repite porque, al inclinarse las vecinas, cambia un poco lo que tapan en la esquina
  for (let i = 0; i < 8; i++) {
    putState(state);
    disp = displacements(F, P, mul(u, move), sel.walls, whole);
    if (!disp) return 'Así también se movería la otra esquina. Prueba dejando fija la otra.';
    if (hitsLock(disp)) return 'Se movería una esquina o pared fijada con el Candado';
    for (const [n, v] of disp) Object.assign(doc.nodes[n], add(doc.nodes[n], v));
    for (const w of wallList()) {
      const a = disp.has(w.a), b = disp.has(w.b);
      if (!a && !b) continue;
      const L = dist(doc.nodes[w.a], doc.nodes[w.b]), dL = L - len0.get(w.id);
      if (L < 1) return NO_ROOM;
      if (Math.abs(dL) < 0.005) continue;
      w.len = Math.round((w.len + dL) * 10) / 10;
      // Puertas, ventanas y marcas conservan su distancia a la esquina que no se movió
      for (const it of attachedTo(w.id)) { if (a && !b) it.at += dL; keepInside(it, L); }
    }
    rebuild();
    const diff = target - realLen(sel);
    if (Math.abs(diff) < 0.005) break;
    move += diff;
  }
  if (dot(sub(doc.nodes[P], doc.nodes[F]), u) < 1) return NO_ROOM;
  if (G.faces.filter((f) => f.inner).length !== spaces) return NO_ROOM;
  for (const k of crossings()) if (!before.has(k)) return NO_ROOM;

  // La medida que se ve es exactamente la escrita
  const edge = doc.walls[sel.walls[fixed === 0 ? sel.walls.length - 1 : 0]];
  edge.len += target + hidden(sel) - sel.walls.reduce((s, id) => s + doc.walls[id].len, 0);

  // Si dos elementos quedaron encimados, se corren lo justo para caber
  for (const o of Object.values(doc.openings)) {
    const w = doc.walls[o.wall];
    if (!disp.has(w.a) && !disp.has(w.b)) continue;
    const width = openW(o), s = freeSpot(o.wall, width, span(o)[0], o.id);
    if (s === null) return 'No caben sus puertas o ventanas con esa medida';
    if (Math.abs(s - span(o)[0]) > 0.05) o.at = s + o.anchor * width;
  }
  rebuild();
  return null;
}
