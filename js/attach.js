// Imán de las paredes abiertas: al arrastrar un grupo de paredes que no cierra un espacio, sus
// puntas sueltas se pegan a la pared (o a la punta suelta) de destino y quedan unidas a ella.
import { doc, wallsAt, wallList, degree, splitWall, moveNode } from './model.js';
import { G, hkey, bodyAcross, rebuild } from './topology.js';
import { markPoint } from './openings.js';
import { replaceNode } from './join.js';
import { uniteCrossings } from './cross.js';
import { sub, add, mul, dist, cross, norm, projSeg } from './geom.js';

const TOL = 0.6;
const dot = (p, q) => p.x * q.x + p.y * q.y;

/** Puntas sueltas del grupo: [{ id, w, P, d }], con d hacia afuera de la pared. */
function tips(group) {
  return [...group].filter((n) => degree(n) === 1).map((id) => {
    const w = wallsAt(id)[0], P = doc.nodes[id];
    return { id, w, P, d: norm(sub(P, doc.nodes[w.a === id ? w.b : w.a])) };
  });
}

/** Paredes a las que llega una punta: gap = lo que falta (o sobra) hasta su cara; X = punto en su línea. */
function targets(tip, group, reach) {
  const out = [];
  for (const id in G.geo) {
    const g = G.geo[id];
    if (group.has(g.w.a) || !!g.w.ext !== !!tip.w.ext) continue;
    const den = cross(tip.d, g.u);
    if (Math.abs(den) < 0.5) continue;
    const v = sub(g.A, tip.P), t = cross(v, g.u) / den, s = cross(v, tip.d) / den;
    const gap = t - bodyAcross(g, mul(tip.d, -1));
    if (Math.abs(gap) <= reach && s > -reach && s < g.len + reach) out.push({ g, gap, s, X: add(tip.P, mul(tip.d, t)) });
  }
  return out.sort((p, q) => Math.abs(p.gap) - Math.abs(q.gap));
}

const looseEnds = (group) => Object.values(doc.nodes).filter((n) => !group.has(n.id) && degree(n.id) === 1);

/** Corrección { x, y, mark? } para que el grupo quede pegado, o null. */
export function pullGroup(group, reach, reachCorner) {
  const list = tips(group);
  let best = null;
  for (const tip of list) {
    for (const n of looseEnds(group)) {
      const d = dist(n, tip.P);
      if (d <= reach && !!wallsAt(n.id)[0].ext === !!tip.w.ext && (!best || d < best.d)) best = { d, c: sub(n, tip.P), done: true };
    }
  }
  if (best) return best.c;
  for (const tip of list) {
    const k = targets(tip, group, reach)[0];
    if (k && (!best || Math.abs(k.gap) < best.d)) best = { d: Math.abs(k.gap), c: mul(tip.d, k.gap), tip, k };
  }
  if (!best) return null;
  const { tip, k } = best, u = k.g.u;
  // Otra punta que llega a una pared en distinta dirección (rincón)
  for (const o of list) {
    const q = Math.abs(cross(o.d, tip.d)) > 0.5 && targets(o, group, reach)[0];
    if (!q) continue;
    const slide = (q.gap - dot(best.c, o.d)) / dot(u, o.d);
    if (Math.abs(slide) <= reach * 2) return add(best.c, mul(u, slide));
  }
  // A lo largo de la pared: primero una marca del flexómetro, después sus esquinas
  const along = (p) => dot(sub(p, k.g.A), u);
  let slide = null, mark = null;
  for (const t of list) {
    const tw = G.geo[t.w.id], hit = targets(t, group, reach)[0];
    if (hit?.g !== k.g) continue;
    const middle = along(add(t.P, mul(tw.n, (tw.o1 + tw.o2) / 2)));
    for (const m of Object.values(doc.marks)) {
      if (m.wall !== k.g.w.id) continue;
      const v = along(markPoint(m)) - middle;
      if (Math.abs(v) <= reach && (slide === null || Math.abs(v) < Math.abs(slide))) { slide = v; mark = m.id; }
    }
  }
  if (slide === null) {
    for (const t of list) {
      if (targets(t, group, reach)[0]?.g !== k.g) continue;
      for (const e of [0, k.g.len]) {
        const v = e - along(t.P);
        if (Math.abs(v) <= reachCorner && (slide === null || Math.abs(v) < Math.abs(slide))) slide = v;
      }
    }
  }
  return slide === null ? best.c : { ...add(best.c, mul(u, slide)), mark };
}

/** Une de verdad las puntas que quedaron tocando. Devuelve true si unió algo. */
export function attachGroup(group) {
  let any = false;
  for (const tip of tips(group)) {
    rebuild();
    delete tip.w.twin;
    const end = looseEnds(group).find((n) => dist(n, tip.P) < TOL);
    if (end) { replaceNode(tip.id, end.id); any = true; continue; }
    const k = targets(tip, group, TOL).find((q) => q.s > -TOL && q.s < q.g.len + TOL);
    if (!k) continue;
    // Puesta dentro de un espacio: desde ahora se mueven juntos
    const side = dot(k.g.n, tip.d) < 0 ? k.g.w.a : k.g.w.b;
    if (G.faces[G.faceOf.get(hkey(k.g.w.id, side))].inner) tip.w.twin = true;
    const node = k.s < TOL ? k.g.w.a : k.s > k.g.len - TOL ? k.g.w.b : splitWall(k.g.w.id, k.X);
    moveNode(tip.id, doc.nodes[node]);
    replaceNode(tip.id, node);
    any = true;
  }
  if (!any) return false;
  // Si una pared quedó justo encima de otra (en un rincón), pasan a ser una sola
  for (const p of wallList()) {
    const A = doc.nodes[p.a], B = doc.nodes[p.b], L = dist(A, B), u = norm(sub(B, A));
    const twin = wallList().some((q) => {
      if (q === p) return false;
      const C = doc.nodes[q.a], D = doc.nodes[q.b];
      if (projSeg(C, A, B).d > TOL && projSeg(A, C, D).d > TOL) return false;
      if (Math.abs(cross(u, sub(C, A))) > TOL || Math.abs(cross(u, sub(D, A))) > TOL) return false;
      const s = [dot(sub(C, A), u), dot(sub(D, A), u)];
      return Math.min(Math.max(...s), L) - Math.max(Math.min(...s), 0) > 1;
    });
    if (twin) { uniteCrossings(p, true); break; }
  }
  rebuild();
  return true;
}
