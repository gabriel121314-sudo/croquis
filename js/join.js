// Unir habitaciones con imán, y borrar / recuperar tramos de las paredes compartidas.
//
// Al unir, las dos paredes que se tocan pasan a ser una sola con el grosor mayor. Las
// medidas interiores de ambas habitaciones no cambian: se juntan dejando ese grosor entre
// sus caras. La pared compartida recuerda en `own` cómo era la pared de cada habitación,
// para devolvérsela si después se separan (move.js).
import { doc, wallThick, calcThick, wallsAt, splitWall, moveNode, attachedTo, openW, grab, attach, deleteWall, mergeSkirt } from './model.js';
import { G, hkey, rebuild, faceLine, simpleFace, faceCorner, sideOffsets, setFace } from './topology.js';
import { isExterior, roomFaces, roomCenter, pointInPoly } from './rooms.js';
import { span, freeSpot } from './openings.js';
import { sub, add, mul, dist, cross, norm, projSeg } from './geom.js';

const dot = (p, q) => p.x * q.x + p.y * q.y;
const ALIGNED = 0.06; // cm: se considera exactamente en su lugar

const pick = ({ kind, type, thick, height, closet }) => ({ kind, type, thick, height, closet });

/** Deja las esquinas de una habitación suelta en su cara interior, con el grosor hacia afuera. */
export function normalize(face) {
  const hs = simpleFace(face);
  const to = new Map();
  for (let i = 0; i < hs.length; i++) {
    const c = faceCorner(hs[i], hs[(i - 1 + hs.length) % hs.length]);
    if (!c || to.has(hs[i].from)) return;
    to.set(hs[i].from, c);
  }
  for (const [n, p] of to) if (dist(p, doc.nodes[n]) > 1e-6) moveNode(n, p);
  for (const h of hs) setFace(h.w, h.from === h.w.a, 0);
}

/** Parejas de caras enfrentadas: pared de la habitación (h) y pared de otra habitación (k). */
function pairs(face, own, reach) {
  const out = [];
  const mine = simpleFace(face);
  for (const id in G.geo) {
    if (own.has(id) || doc.walls[id].ext) continue;
    const w = doc.walls[id];
    for (const [from, to] of [[w.a, w.b], [w.b, w.a]]) {
      const outer = G.faces[G.faceOf.get(hkey(id, from))], inner = G.faces[G.faceOf.get(hkey(id, to))];
      if (outer.inner || !inner.inner) continue;
      const k = { w, from, to }, K = faceLine(k, G.geo);
      const O = doc.nodes[from], inside = K.off - calcThick(w); // cara interior de la vecina
      const along = (p) => dot(sub(p, O), K.u);
      for (const h of mine) {
        const H = faceLine(h, G.geo);
        if (dot(H.n, K.n) < 0.99999) continue;
        const T = Math.max(calcThick(h.w), calcThick(w));
        const P = add(doc.nodes[h.from], mul(H.n, H.off));
        const delta = inside + T - dot(sub(P, O), K.n);
        if (Math.abs(delta) > reach) continue;
        const a = along(doc.nodes[h.from]), b = along(doc.nodes[h.to]);
        const s0 = Math.min(a, b), s1 = Math.max(a, b), L = G.geo[id].len;
        const overlap = Math.min(s1, L) - Math.max(s0, 0);
        if (overlap < 3) continue;
        out.push({ h, k, K, T, inside, delta, overlap, room: inner, O, along });
      }
    }
  }
  return out;
}

/**
 * Imán: corrección { x, y } para que la habitación quede pegada a otra, o null.
 * tolWall = alcance hacia las paredes; tolCorner = alcance (menor) para alinear esquinas.
 */
export function snapRoom(face, own, tolWall, tolCorner) {
  if (isExterior(face)) return null;
  const list = pairs(face, own, tolWall).sort((p, q) => Math.abs(p.delta) - Math.abs(q.delta));
  const p = list[0];
  if (!p) {
    const c = roomCenter(face.clear);
    const inside = roomFaces().some((r) => r.face !== face && !isExterior(r.face) && pointInPoly(c, r.face.poly));
    return alignRoom(face, own, inside ? tolWall : tolCorner);
  }
  const corr = mul(p.K.n, p.delta);
  let slide = null;
  // Otra pared en distinta dirección (rincón entre dos habitaciones)
  for (const q of list) {
    const den = dot(p.K.u, q.K.n);
    if (Math.abs(den) < 0.2) continue;
    const t = (q.delta - dot(corr, q.K.n)) / den;
    if (Math.abs(t) <= tolWall && (slide === null || Math.abs(t) < Math.abs(slide))) slide = t;
  }
  if (slide === null) {
    // Esquinas a la misma altura
    const on = (poly, off) => poly.filter((c) => Math.abs(dot(sub(c, p.O), p.K.n) - off) < 0.1).map(p.along);
    const theirs = on(p.room.clear, p.inside), ours = on(face.clear, p.inside + p.T - p.delta);
    for (const a of theirs) for (const b of ours) if (Math.abs(a - b) <= tolCorner && (slide === null || Math.abs(a - b) < Math.abs(slide))) slide = a - b;
  }
  return slide === null ? corr : add(corr, mul(p.K.u, slide));
}

/** Al encimar habitaciones: deja en una misma línea las paredes que casi coinciden. */
function alignRoom(face, own, tol) {
  const found = [];
  for (const id in G.geo) {
    if (own.has(id) || doc.walls[id].ext) continue;
    const w = doc.walls[id];
    for (const from of [w.a, w.b]) {
      if (!G.faces[G.faceOf.get(hkey(id, from))].inner) continue;
      const K = faceLine({ w, from }, G.geo), O = add(doc.nodes[from], mul(K.n, K.off));
      for (const h of simpleFace(face)) {
        const H = faceLine(h, G.geo);
        if (dot(H.n, K.n) < 0.99999) continue;
        const delta = dot(sub(O, add(doc.nodes[h.from], mul(H.n, H.off))), K.n);
        if (Math.abs(delta) > tol) continue;
        const s = [h.from, h.to].map((n) => dot(sub(doc.nodes[n], O), K.u));
        if (Math.min(Math.max(...s), G.geo[id].len) - Math.max(Math.min(...s), 0) > 3) found.push({ n: K.n, u: K.u, delta });
      }
    }
  }
  found.sort((p, q) => Math.abs(p.delta) - Math.abs(q.delta));
  const p = found[0];
  if (!p) return null;
  const corr = mul(p.n, p.delta), q = found.find((x) => Math.abs(dot(p.u, x.n)) > 0.2);
  if (!q) return corr;
  const t = (q.delta - dot(corr, q.n)) / dot(p.u, q.n);
  return Math.abs(t) <= tol * 2 ? add(corr, mul(p.u, t)) : corr;
}

/** Cambia una esquina por otra en todo el croquis. */
export function replaceNode(old, id) {
  if (old === id) return;
  const keys = new Map();
  for (const w of wallsAt(old)) {
    keys.set(hkey(w.id, old), hkey(w.id, id));
    if (w.a === old) w.a = id;
    if (w.b === old) w.b = id;
  }
  renameKeys(keys);
  if (doc.nodes[old].fixed) doc.nodes[id].fixed = true;
  delete doc.nodes[old];
}
export function renameKeys(map) {
  for (const r of Object.values(doc.rooms)) r.keys = (r.keys || []).map((k) => map.get(k) || k);
}

/** Une de verdad la habitación con las que quedó tocando. Devuelve true si unió algo. */
export function fuse(face, own) {
  if (isExterior(face)) return false;
  const all = pairs(face, own, ALIGNED).sort((p, q) => q.overlap - p.overlap);
  if (!all.length) return false;
  // Grupos de paredes que caen sobre una misma línea
  const groups = [], usedH = new Set();
  for (const p of all) {
    let g = groups.find((x) => dot(x.n, p.K.n) > 0.99999 && Math.abs(dot(sub(p.O, x.O), x.n)) < ALIGNED);
    if (!g && !usedH.has(p.h.w.id)) groups.push(g = { O: p.O, u: p.K.u, n: p.K.n, hs: [], ks: [], T: 0, D: p.inside + p.T });
    if (!g || (usedH.has(p.h.w.id) && !g.hs.some((h) => h.w === p.h.w))) continue;
    usedH.add(p.h.w.id);
    if (!g.hs.some((h) => h.w === p.h.w)) g.hs.push({ ...p.h });
    if (!g.ks.some((k) => k.w === p.k.w)) g.ks.push({ ...p.k });
    g.T = Math.max(g.T, p.T);
  }
  // Primero se acomodan todas las esquinas (una de rincón cae sobre dos líneas) y después se une
  for (const g of groups) reachLine(g);
  for (const g of groups) fuseLine(g);
  rebuild();
  // Puertas que venían de las dos paredes: si se enciman, se corren lo justo
  for (const o of Object.values(doc.openings)) {
    if (!o.joined) continue;
    delete o.joined;
    const w = openW(o), s = freeSpot(o.wall, w, span(o)[0], o.id);
    if (s === null) delete doc.openings[o.id];
    else if (Math.abs(s - span(o)[0]) > 0.05) o.at = s + o.anchor * w;
  }
  return true;
}

/** Lleva las esquinas de la habitación hasta la línea de la pared vecina. */
export function reachLine({ O, n, hs, D }) {
  const hw = new Set(hs.map((h) => h.w.id));
  for (const id of new Set(hs.flatMap((h) => [h.from, h.to]))) {
    const N = doc.nodes[id];
    const dirs = wallsAt(id).filter((w) => !hw.has(w.id))
      .map((w) => norm(sub(doc.nodes[w.a === id ? w.b : w.a], N))).filter((d) => Math.abs(dot(d, n)) > 0.3);
    const d = dirs[0] || n;
    moveNode(id, add(N, mul(d, -dot(sub(N, O), n) / dot(d, n))));
  }
  for (const h of hs) setFace(h.w, h.from === h.w.a, D);
}

function fuseLine({ O, u, n, hs, ks, T }) {
  const hw = new Set(hs.map((h) => h.w.id)), kw = new Set(ks.map((k) => k.w.id));
  const along = (id) => dot(sub(doc.nodes[id], O), u);

  // 1. Donde termina una, se parte la otra
  const inside = (w, id) => {
    const a = along(w.a), b = along(w.b), p = along(id);
    return p > Math.min(a, b) + 0.6 && p < Math.max(a, b) - 0.6;
  };
  const split = (set, w, id) => {
    const m = splitWall(w.id, doc.nodes[id]);
    for (const x of wallsAt(m)) set.add(x.id);
    return m;
  };
  const ends = (set) => new Set([...set].flatMap((id) => [doc.walls[id].a, doc.walls[id].b]));
  for (const id of ends(hw)) {
    const near = [...ends(kw)].find((x) => Math.abs(along(x) - along(id)) <= 0.6);
    if (near) { replaceNode(id, near); continue; }
    const k = [...kw].map((x) => doc.walls[x]).find((w) => inside(w, id));
    if (k) replaceNode(id, split(kw, k, id));
  }
  for (const id of ends(kw)) {
    const h = [...hw].map((x) => doc.walls[x]).find((w) => w.a !== id && w.b !== id && inside(w, id));
    if (h) replaceNode(split(hw, h, id), id);
  }

  // 2. Los tramos repetidos quedan como una sola pared
  for (const hid of [...hw]) {
    const h = doc.walls[hid];
    const k = [...kw].map((x) => doc.walls[x]).find((w) => (w.a === h.a && w.b === h.b) || (w.a === h.b && w.b === h.a));
    if (k) mergeWalls(h, k, n, T);
  }
}

function mergeWalls(h, k, n, T) {
  const A = doc.nodes[k.a], B = doc.nodes[k.b], v = norm(sub(B, A));
  const plus = dot({ x: -v.y, y: v.x }, n) > 0; // la habitación que llega queda del lado +n de k
  const { o1, o2 } = sideOffsets(k, calcThick(k));
  const hp = pick(h), kp = pick(k);
  const thick = h.thick != null || k.thick != null ? Math.max(wallThick(h), wallThick(k)) : null;
  if (calcThick(h) > calcThick(k) + 0.01) k.type = h.type;
  if (!h.closet) delete k.closet; // una pared de verdad manda sobre una línea de closet
  k.thick = thick;
  if (Math.abs(calcThick(k) - T) > 0.01) k.mt = T;
  if (k.kind === 'half' && h.kind !== 'half') { k.kind = h.kind; k.height = h.height; }
  k.own = plus ? { a: hp, b: kp } : { a: kp, b: hp };
  setFace(k, !plus, plus ? -o1 : o2); // la cara de la vecina no se mueve
  if (h.fixed) k.fixed = true;
  mergeSkirt(k, h);

  renameKeys(new Map([[hkey(h.id, h.a), hkey(k.id, h.a)], [hkey(h.id, h.b), hkey(k.id, h.b)]]));
  for (const it of grab(h)) {
    const o = it.o;
    attach(it, k);
    if (!o.kind) continue;
    const mid = (q) => q.at + (0.5 - q.anchor) * openW(q);
    // Al separarlas, la puerta quedó copiada en las dos paredes: vuelve a ser una sola
    const twin = attachedTo(k.id).some((q) => q !== o && q.kind === o.kind && Math.abs(mid(q) - mid(o)) < 3 && Math.abs(openW(q) - openW(o)) < 3);
    if (twin) delete doc.openings[o.id]; else o.joined = true;
  }
  delete doc.walls[h.id];
}

// ---------- Tramos borrados entre dos espacios (se pueden recuperar) ----------
/** Borra una pared. Si separaba dos espacios, guarda el tramo para poder recuperarlo. */
export function eraseWall(id) {
  const g = G.geo[id];
  if (g?.shared) {
    doc.ghosts[id] = {
      id, wall: { ...g.w }, A: { x: g.A.x, y: g.A.y }, B: { x: g.B.x, y: g.B.y },
      openings: attachedTo(id).filter((o) => o.kind).map((o) => ({ ...o })),
    };
  }
  deleteWall(id);
}

const NEAR = 10;
const nodeNear = (p) => Object.values(doc.nodes).filter((n) => dist(n, p) <= NEAR).sort((a, b) => dist(a, p) - dist(b, p))[0];
const wallNear = (p) => Object.values(doc.walls)
  .map((w) => ({ w, ...projSeg(p, doc.nodes[w.a], doc.nodes[w.b]) }))
  .filter((r) => r.d <= NEAR).sort((a, b) => a.d - b.d)[0];

/** Tramos borrados que todavía calzan en el croquis, con las puntas de su línea central. */
export function ghostList() {
  return Object.values(doc.ghosts).filter((g) => [g.A, g.B].every((p) => nodeNear(p) || wallNear(p))).map((g) => {
    const u = norm(sub(g.B, g.A)), { o1, o2 } = sideOffsets(g.wall);
    const c = mul({ x: -u.y, y: u.x }, (o1 + o2) / 2);
    return { id: g.id, g, A: add(g.A, c), B: add(g.B, c) };
  });
}
export function ghostAt(p, tol) {
  return ghostList().map((x) => ({ ...x, d: projSeg(p, x.A, x.B).d })).filter((x) => x.d <= tol).sort((a, b) => a.d - b.d)[0] || null;
}

/** Vuelve a poner un tramo borrado, con sus puertas y ventanas. */
export function restoreGhost(id) {
  const g = doc.ghosts[id];
  delete doc.ghosts[id];
  const end = (p) => {
    const n = nodeNear(p);
    if (n) return n.id;
    const r = wallNear(p);
    return r && splitWall(r.w.id, r.q);
  };
  const a = end(g.A), b = end(g.B);
  if (!a || !b || a === b || wallsAt(a).some((w) => w.a === b || w.b === b)) return false;
  doc.walls[id] = { ...g.wall, a, b, len: dist(doc.nodes[a], doc.nodes[b]) };
  for (const o of g.openings) doc.openings[o.id] = { ...o };
  return true;
}
