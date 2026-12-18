// Habitaciones dibujadas una encima de la otra: para borrar solo el tramo que se toca, las
// paredes que se cruzan se parten en sus cruces y quedan unidas ahí.
import { doc, wallList, splitWall, wallsAt, attachedTo, openW, grab, attach } from './model.js';
import { hkey } from './topology.js';
import { replaceNode, renameKeys } from './join.js';
import { dist, sub, add, mul, cross, projSeg } from './geom.js';

const TOL = 0.6; // cm: más cerca que esto se considera el mismo punto

const A = (w) => doc.nodes[w.a], B = (w) => doc.nodes[w.b];
const touches = (p, q) => p.a === q.a || p.a === q.b || p.b === q.a || p.b === q.b;

/** Distancia desde el inicio de w al punto P si cae sobre ella (no en sus puntas), o null. */
function onWall(w, P) {
  const r = projSeg(P, A(w), B(w)), L = dist(A(w), B(w));
  return r.d < TOL && r.t * L > TOL && (1 - r.t) * L > TOL ? r.t * L : null;
}

/** Punto donde se cruzan dos paredes, lejos de sus puntas, o null. */
function crossAt(p, q) {
  if (touches(p, q)) return null;
  const u = sub(B(p), A(p)), v = sub(B(q), A(q)), den = cross(u, v);
  if (Math.abs(den) < 1e-6) return null;
  const w = sub(A(q), A(p)), t = cross(w, v) / den, s = cross(w, u) / den;
  const et = TOL / dist(A(p), B(p)), es = TOL / dist(A(q), B(q));
  return t > et && t < 1 - et && s > es && s < 1 - es ? add(A(p), mul(u, t)) : null;
}

/** Puntos (cm desde su inicio) en que otras paredes cruzan o tocan a w sin estar unidas a ella. */
function cuts(w) {
  const out = new Set();
  for (const q of wallList()) {
    if (q === w) continue;
    const X = crossAt(w, q);
    if (X) out.add(dist(A(w), X));
    for (const n of [q.a, q.b]) {
      if (n === w.a || n === w.b) continue;
      const s = onWall(w, doc.nodes[n]);
      if (s !== null) out.add(s);
    }
  }
  return [...out].sort((a, b) => a - b);
}

/** Tramo de w entre cruces que contiene el punto: { A, B }, o null si nada la cruza. */
export function pieceAt(w, p) {
  const c = cuts(w);
  if (!c.length) return null;
  const L = dist(A(w), B(w)), s = projSeg(p, A(w), B(w)).t * L;
  const all = [0, ...c, L], i = Math.max(0, all.findIndex((v, k) => k < all.length - 1 && s <= all[k + 1]));
  const u = mul(sub(B(w), A(w)), 1 / L);
  return { A: add(A(w), mul(u, all[i])), B: add(A(w), mul(u, all[i + 1])) };
}

const related = (p, q) => touches(p, q) || !!crossAt(p, q)
  || [q.a, q.b].some((n) => onWall(p, doc.nodes[n]) !== null) || [p.a, p.b].some((n) => onWall(q, doc.nodes[n]) !== null)
  || [p.a, p.b].some((n) => [q.a, q.b].some((m) => dist(doc.nodes[n], doc.nodes[m]) < TOL));

/** Parte y une en sus cruces todas las paredes del dibujo al que pertenece w. */
export function uniteCrossings(w) {
  const set = new Set([w]);
  for (const p of set) for (const q of wallList()) if (!set.has(q) && related(p, q)) set.add(q);
  const list = () => [...set].filter((x) => doc.walls[x.id] === x);
  const split = (x, P) => { const m = splitWall(x.id, P); wallsAt(m).forEach((y) => set.add(y)); return m; };

  // Cruces
  for (let again = true, guard = 0; again && guard < 2000; guard++) {
    again = false;
    const ws = list();
    for (let i = 0; i < ws.length && !again; i++) {
      for (let j = i + 1; j < ws.length && !again; j++) {
        const X = crossAt(ws[i], ws[j]);
        if (X) { replaceNode(split(ws[i], X), split(ws[j], X)); again = true; }
      }
    }
  }
  // Esquinas en el mismo punto
  const nodes = () => [...new Set(list().flatMap((x) => [x.a, x.b]))];
  const ns = nodes();
  for (let i = 0; i < ns.length; i++) {
    for (let j = i + 1; j < ns.length; j++) {
      if (doc.nodes[ns[i]] && doc.nodes[ns[j]] && dist(doc.nodes[ns[i]], doc.nodes[ns[j]]) < TOL) replaceNode(ns[j], ns[i]);
    }
  }
  for (const x of list()) if (x.a === x.b) delete doc.walls[x.id];
  // Esquinas que caen sobre otra pared
  for (const n of nodes()) {
    for (const x of list()) {
      if (x.a !== n && x.b !== n && onWall(x, doc.nodes[n]) !== null) replaceNode(split(x, doc.nodes[n]), n);
    }
  }
  // Tramos dibujados dos veces
  const seen = new Map();
  for (const x of list()) {
    const k = [x.a, x.b].sort().join();
    if (seen.has(k)) dropTwin(x, seen.get(k)); else seen.set(k, x);
  }
}

function dropTwin(x, keep) {
  renameKeys(new Map([x.a, x.b].map((n) => [hkey(x.id, n), hkey(keep.id, n)])));
  const mid = (o) => o.at + (0.5 - o.anchor) * openW(o);
  for (const it of grab(x)) {
    attach(it, keep);
    const o = it.o;
    if (o.kind && attachedTo(keep.id).some((q) => q !== o && q.kind && Math.abs(mid(q) - mid(o)) < (openW(q) + openW(o)) / 2)) delete doc.openings[o.id];
  }
  if (x.fixed) keep.fixed = true;
  delete doc.walls[x.id];
}
