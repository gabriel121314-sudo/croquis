// Topología del croquis: detecta espacios cerrados (caras del grafo de paredes)
// y calcula el polígono de cada pared con uniones limpias en las esquinas.
//
// Regla: la línea entre esquinas es la cara INTERIOR. Si una pared tiene una
// habitación a un solo lado, el grosor se dibuja hacia el otro lado (afuera).
// Si no tiene habitación (suelta) o divide un espacio en dos, el grosor va centrado.
// El lado se recuerda en la pared (off: -1, 0, 1) para que nada se corra cuando después
// se arma o se borra otra habitación al lado.
import { doc, wallList, wallThick, calcThick } from './model.js';
import { sub, add, mul, norm, cross, dist } from './geom.js';

/** Resultado del último cálculo (se rehace en cada dibujo). */
export let G = { star: {}, faces: [], faceOf: new Map(), geo: {}, runs: [], runOf: new Map(), center: {} };

export const hkey = (wallId, fromNode) => wallId + '>' + fromNode;

export function rebuild() {
  const star = {};
  for (const w of wallList()) {
    const A = doc.nodes[w.a], B = doc.nodes[w.b];
    if (!A || !B) continue;
    (star[w.a] ||= []).push({ w, from: w.a, to: w.b, ang: Math.atan2(B.y - A.y, B.x - A.x) });
    (star[w.b] ||= []).push({ w, from: w.b, to: w.a, ang: Math.atan2(A.y - B.y, A.x - B.x) });
  }
  for (const k in star) star[k].sort((p, q) => p.ang - q.ang);

  // Recorrido de caras: desde cada media-pared, en la esquina de llegada se toma
  // la pared anterior en orden angular. Las caras con área positiva son espacios cerrados
  // y quedan al lado +n (n = normal izquierda) de cada media-pared que las recorre.
  const next = (h) => {
    const list = star[h.to];
    const i = list.findIndex((e) => e.w === h.w && e.to === h.from);
    return list[(i - 1 + list.length) % list.length];
  };
  const faceOf = new Map();
  const faces = [];
  for (const k in star) {
    for (const h of star[k]) {
      if (faceOf.has(hkey(h.w.id, h.from))) continue;
      const hs = [];
      let cur = h, guard = 0;
      while (!faceOf.has(hkey(cur.w.id, cur.from)) && guard++ < 100000) {
        faceOf.set(hkey(cur.w.id, cur.from), faces.length);
        hs.push(cur);
        cur = next(cur);
      }
      let area = 0;
      for (const e of hs) {
        const p = doc.nodes[e.from], q = doc.nodes[e.to];
        area += p.x * q.y - q.x * p.y;
      }
      area /= 2;
      faces.push({
        hs, area, inner: area > 1,
        keys: hs.map((e) => hkey(e.w.id, e.from)),
        poly: hs.map((e) => doc.nodes[e.from]),
      });
    }
  }

  // Lado del grosor de cada pared
  const geo = {};
  for (const w of wallList()) {
    const A = doc.nodes[w.a], B = doc.nodes[w.b];
    if (!A || !B) continue;
    const u = norm(sub(B, A));
    const n = { x: -u.y, y: u.x };
    const t = wallThick(w);
    const left = faces[faceOf.get(hkey(w.id, w.a))];
    const right = faces[faceOf.get(hkey(w.id, w.b))];
    const li = !!left?.inner, ri = !!right?.inner;
    let o1, o2, roomSide = 0;
    if (li && !ri) roomSide = 1;
    else if (ri && !li) roomSide = -1;
    if (w.off == null && (li || ri)) w.off = w.ext ? roomSide : -roomSide;
    ({ o1, o2 } = sideOffsets(w));
    const { o1: m1, o2: m2 } = sideOffsets(w, calcThick(w)); // caras con que se mide
    // Pared entre dos espacios distintos (no una pared suelta dentro de uno solo)
    const shared = li && ri && left !== right;
    geo[w.id] = { w, A, B, u, n, t, o1, o2, m1, m2, roomSide, shared, len: dist(A, B) };
  }

  G = { star, faces, faceOf, geo, ...faceRuns(star, faces, faceOf, geo), center: {} };
  for (const f of faces) if (f.inner) { f.clear = clearPoly(f, geo); f.floor = polyArea(f.clear); }
  const corner = {}; // puntas de cada pared en su esquina, para rellenar el encuentro
  for (const id in geo) {
    const g = geo[id];
    const ea = endPoints(g, g.w.a);
    const eb = endPoints(g, g.w.b);
    g.poly = [ea.R, eb.L, eb.R, ea.L];
    corner[hkey(id, g.w.a)] = ea;
    corner[hkey(id, g.w.b)] = eb;
    (G.center[g.w.a] ||= []).push(ea.L, ea.R);
    (G.center[g.w.b] ||= []).push(eb.L, eb.R);
  }
  // Encuentros de tres o más paredes de distinto grosor: el hueco que queda al centro
  G.joints = [];
  for (const n in star) {
    if (star[n].length < 3) continue;
    const poly = star[n].flatMap((e) => { const c = corner[hkey(e.w.id, n)]; return [c.R, c.L]; });
    const wide = star[n].map((e) => e.w).sort((p, q) => wallThick(q) - wallThick(p))[0];
    if (polyArea(poly) > 0.5) G.joints.push({ poly, wall: wide });
  }
  // Punto medio de cada esquina (centro del encuentro de las paredes)
  for (const n in G.center) {
    const c = G.center[n];
    G.center[n] = { x: c.reduce((s, p) => s + p.x, 0) / c.length, y: c.reduce((s, p) => s + p.y, 0) / c.length };
  }
  return G;
}

/**
 * Bordes de una pared respecto de su línea de esquinas. `base` es la cara que no se mueve
 * si cambia el grosor (0 = la línea misma); `off`, hacia qué lado crece.
 */
export function sideOffsets(w, t = wallThick(w)) {
  const b = w.base || 0;
  if (w.off === -1) return { o1: b - t, o2: b };
  if (w.off === 1) return { o1: b, o2: b + t };
  return { o1: -t / 2, o2: t / 2 };
}
/** Fija la cara de un lado a `d` cm de la línea (hacia ese lado); el grosor crece hacia el otro. */
export function setFace(w, sideA, d) {
  w.off = sideA ? -1 : 1;
  if (Math.abs(d) > 1e-6) w.base = sideA ? d : -d; else delete w.base;
}

export const polyArea = (P) => P.reduce((s, p, i) => s + cross(p, P[(i + 1) % P.length]), 0) / 2;

/** Cara visible de una media-pared, del lado de su espacio: normal y distancia a la línea de esquinas. */
export function faceLine(h, geo) {
  const g = geo[h.w.id], fwd = h.from === h.w.a;
  const u = fwd ? g.u : mul(g.u, -1);
  return { u, n: { x: -u.y, y: u.x }, off: fwd ? g.m2 : -g.m1 };
}

/** Distancia, a lo largo de la cara h, entre la esquina y el cruce con la cara k (0 si son paralelas). */
export function cornerShift(h, k, geo) {
  const H = faceLine(h, geo), K = faceLine(k, geo);
  const den = cross(H.u, K.u);
  if (Math.abs(den) < 0.05) return 0;
  return cross(sub(mul(K.n, K.off), mul(H.n, H.off)), K.u) / den;
}

/** Contorno interior real de un espacio (descuenta el grosor; ignora paredes sueltas). */
/** Contorno de un espacio sin las paredes sueltas que entran en él. */
export function simpleFace(face) {
  let hs = [...face.hs];
  for (let i = 0; i < hs.length && hs.length > 2;) {
    const j = (i + 1) % hs.length;
    if (hs[i].w === hs[j].w) { hs = hs.filter((_, k) => k !== i && k !== j); i = 0; } else i++;
  }
  return hs;
}

/** Esquina interior real entre la media-pared h y la anterior, o null si hay un escalón entre ellas. */
export function faceCorner(h, prev, geo = G.geo) {
  const N = doc.nodes[h.from], H = faceLine(h, geo), K = faceLine(prev, geo);
  if (Math.abs(cross(H.u, K.u)) >= 0.05) return add(N, add(mul(H.n, H.off), mul(H.u, cornerShift(h, prev, geo))));
  return Math.abs(H.off - K.off) > 0.01 ? null : add(N, mul(H.n, H.off));
}

export function clearPoly(face, geo) {
  const hs = simpleFace(face);
  const out = [];
  hs.forEach((h, i) => {
    const prev = hs[(i - 1 + hs.length) % hs.length];
    const N = doc.nodes[h.from], H = faceLine(h, geo), K = faceLine(prev, geo);
    if (Math.abs(cross(H.u, K.u)) < 0.05) {
      out.push(add(N, mul(K.n, K.off)));
      if (Math.abs(H.off - K.off) > 0.01) out.push(add(N, mul(H.n, H.off)));
    } else out.push(add(N, add(mul(H.n, H.off), mul(H.u, cornerShift(h, prev, geo)))));
  });
  return out;
}

/** Cuánto ocupan las paredes de una esquina en la dirección dir (cm desde la esquina). */
export function bodyAt(nodeId, dir) {
  const list = G.star[nodeId] || [];
  if (list.length < 2) return 0;
  return Math.max(0, ...list.map((e) => bodyAcross(G.geo[e.w.id], dir)));
}
/** Cuánto ocupa una pared en la dirección dir, desde su línea de esquinas. */
export function bodyAcross(g, dir) {
  const c = dir.x * g.n.x + dir.y * g.n.y;
  if (Math.abs(c) < 0.3) return 0;
  return c > 0 ? g.m2 / c : g.m1 / c;
}

/** La media-pared k sigue derecho a h y es la misma pared (cortada por otra en ese punto). */
function continues(star, h, k, geo) {
  if (h.w === k.w || star[h.to].length < 3) return false;
  // Un tramo compartido se compara por cómo es la pared de esta habitación
  const mine = (e) => e.w.own?.[e.from === e.w.a ? 'a' : 'b'] || e.w;
  const p = mine(h), q = mine(k);
  if (['kind', 'type', 'thick', 'height', 'closet'].some((x) => p[x] !== q[x])) return false;
  if (Math.abs(faceLine(h, geo).off - faceLine(k, geo).off) > 0.01) return false;
  return Math.cos(h.ang - k.ang) > 0.9999;
}

/**
 * Agrupa las medias-paredes de cada cara en tramos con medida propia. Una pared cortada
 * por otra queda separada solo por el lado del corte; por el lado sin corte es un tramo
 * único con el largo completo.
 * Tramo: { hs, face, inner, len, cut, loose, fixed, r0, r1 }
 * len es la medida REAL de la cara; r0 y r1, lo que tapan otras paredes en cada punta.
 */
function faceRuns(star, faces, faceOf, geo) {
  const runs = [], runOf = new Map();
  const chained = (h) => star[h.to].some((k) => continues(star, h, k, geo));
  for (const face of faces) {
    const n = face.hs.length;
    let start = 0;
    while (start < n - 1 && continues(star, face.hs[(start - 1 + n) % n], face.hs[start], geo)) start++;
    for (let i = 0; i < n; i++) {
      const h = face.hs[(start + i) % n];
      const prev = i ? face.hs[(start + i - 1) % n] : null;
      if (prev && continues(star, prev, h, geo)) runs[runs.length - 1].hs.push(h);
      else runs.push({ hs: [h], face, inner: face.inner, prev: face.hs[(start + i - 1 + n) % n] });
      runs[runs.length - 1].next = face.hs[(start + i + 1) % n];
    }
  }
  for (const r of runs) {
    const first = r.hs[0], last = r.hs[r.hs.length - 1];
    r.fixed = r.hs.every((h) => h.w.fixed);
    r.loose = r.hs.every((h) => faceOf.get(hkey(h.w.id, h.w.a)) === faceOf.get(hkey(h.w.id, h.w.b)));
    r.cut = chained(last) || star[first.from].some((k) => continues(star, { w: k.w, from: k.to, to: first.from, ang: k.ang + Math.PI }, first, geo));
    // Una esquina simple de paredes sueltas no descuenta: ahí vale lo que se escribió.
    const hidden = (node, h, k, sign) => {
      if (h.w === k.w) return 0;
      const real = r.inner && !r.loose;
      if (!real && star[node].length < 3) return 0;
      const s = sign * cornerShift(h, k, geo);
      return real ? s : Math.max(0, s);
    };
    r.r0 = hidden(first.from, first, r.prev, 1);
    r.r1 = hidden(last.to, last, r.next, -1);
    r.len = Math.round((r.hs.reduce((s, h) => s + h.w.len, 0) - r.r0 - r.r1) * 10) / 10;
    for (const h of r.hs) runOf.set(hkey(h.w.id, h.from), r);
  }
  return { runs, runOf };
}

/** Línea de un borde de la pared vista desde la esquina N (dirección hacia afuera de N). */
function edgeLine(g, N, side) {
  const P = doc.nodes[N];
  const atA = N === g.w.a;
  const d = atA ? g.u : mul(g.u, -1);
  const nl = { x: -d.y, y: d.x };
  const off = side === 'L' ? (atA ? g.o2 : -g.o1) : (atA ? g.o1 : -g.o2);
  return { p: add(P, mul(nl, off)), d };
}

function meet(l1, l2, P, maxDist) {
  const den = cross(l1.d, l2.d);
  if (Math.abs(den) < 0.05) return null; // casi paralelas
  const t = cross(sub(l2.p, l1.p), l2.d) / den;
  const pt = add(l1.p, mul(l1.d, t));
  return dist(pt, P) > maxDist ? null : pt;
}

function endPoints(g, N) {
  const list = G.star[N] || [];
  const L0 = edgeLine(g, N, 'L'), R0 = edgeLine(g, N, 'R');
  if (list.length < 2) return { L: L0.p, R: R0.p };
  const k = list.length;
  const i = list.findIndex((e) => e.w === g.w && e.from === N);
  const pos = G.geo[list[(i + 1) % k].w.id];
  const neg = G.geo[list[(i - 1 + k) % k].w.id];
  const P = doc.nodes[N];
  const maxD = 8 * Math.max(g.t, pos.t, neg.t);
  return {
    L: meet(L0, edgeLine(pos, N, 'R'), P, maxD) || L0.p,
    R: meet(R0, edgeLine(neg, N, 'L'), P, maxD) || R0.p,
  };
}

/** Pared bajo un punto (con tolerancia en cm). */
export function wallAt(wp, tol) {
  let best = null, bd = Infinity;
  for (const id in G.geo) {
    const g = G.geo[id];
    const v = sub(wp, g.A);
    const along = v.x * g.u.x + v.y * g.u.y;
    const perp = v.x * g.n.x + v.y * g.n.y;
    if (along < -tol || along > g.len + tol) continue;
    if (perp < g.o1 - tol || perp > g.o2 + tol) continue;
    const score = Math.abs(perp - (g.o1 + g.o2) / 2) + Math.max(0, -along, along - g.len);
    if (score < bd) { bd = score; best = g.w; }
  }
  return best;
}
