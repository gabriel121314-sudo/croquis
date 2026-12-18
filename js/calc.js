// Cálculos del resumen: m² de piso, m² de paredes y metros lineales de guardapolvo de cada
// espacio cerrado. Todo en cm y cm². Se calcula de cero cada vez, así nunca queda atrasado.
//
// - Paredes: cara interior de cada pared x su altura, menos puertas, ventanas y vanos.
//   Una pared compartida cuenta en los dos espacios, cada uno con su cara. Una pared suelta
//   cuenta por sus dos caras en el espacio donde está dibujada.
// - Escaleras: el trozo de pared que tapan se descuenta siempre; el piso, solo si se pidió.
// - Vanos en muros de 11 cm o más: se suma su interior (dos costados y la parte de arriba) y
//   su piso, repartidos entre los espacios que une.
// - Un grosor cambiado a mano no altera las medidas: se usa el estándar (salvo en los vanos).
// - Guardapolvo: perímetro interior menos el ancho de puertas y vanos (sin paredes sueltas).
import { doc, wallList, wallThick, wallHeight, openW, openH, attachedTo } from './model.js';
import { G, hkey, faceLine, cornerShift, clearPoly, polyArea } from './topology.js';
import { roomFaces, pointInPoly, isExterior } from './rooms.js';
import { span } from './openings.js';
import { stairList } from './stairs.js';
import { sub } from './geom.js';

const VANO_MIN = 11;  // cm: grosor desde el cual se cuenta el interior de un vano
const CONTACT = 3;    // cm: una escalera a esta distancia se considera pegada a la pared
const dot = (p, q) => p.x * q.x + p.y * q.y;
const common = (a, b) => Math.max(0, Math.min(a[1], b[1]) - Math.max(a[0], b[0]));

const isLoose = (w) => G.faceOf.get(hkey(w.id, w.a)) === G.faceOf.get(hkey(w.id, w.b));

/** Parte visible de una media-pared, medida desde su esquina de partida: [inicio, fin]. */
function visible(face, i) {
  const h = face.hs[i], L = G.geo[h.w.id].len;
  if (face.inner || isLoose(h.w)) {
    const r = G.runOf.get(hkey(h.w.id, h.from));
    return [r.hs[0] === h ? r.r0 : 0, r.hs[r.hs.length - 1] === h ? L - r.r1 : L];
  }
  // Por fuera de una habitación (cuando está dibujada dentro de otra)
  const n = face.hs.length, prev = face.hs[(i - 1 + n) % n], next = face.hs[(i + 1) % n];
  return [prev.w === h.w ? 0 : cornerShift(h, prev, G.geo), next.w === h.w ? L : L + cornerShift(h, next, G.geo)];
}

/** Trozos de una cara tapados por escaleras, sin repetir. */
function behindStairs(h, seen) {
  const N = doc.nodes[h.from], { u, n, off } = faceLine(h, G.geo);
  const parts = [];
  for (const s of stairList()) {
    const cs = [[s.x, s.y], [s.x + s.w, s.y], [s.x + s.w, s.y + s.h], [s.x, s.y + s.h]]
      .map(([x, y]) => sub({ x, y }, N)).map((v) => ({ a: dot(v, u), p: dot(v, n) - off }));
    const near = Math.min(...cs.map((c) => c.p)), g = G.geo[h.w.id];
    const drawn = (h.from === h.w.a ? g.o2 : -g.o1) - off; // cara dibujada, si su grosor es especial
    if (near < Math.min(0, drawn) - CONTACT || near > Math.max(0, drawn) + CONTACT || cs.filter((c) => c.p - near < 0.5).length < 2) continue;
    const a = Math.max(seen[0], Math.min(...cs.map((c) => c.a))), b = Math.min(seen[1], Math.max(...cs.map((c) => c.a)));
    if (b > a) parts.push([a, b]);
  }
  parts.sort((p, q) => p[0] - q[0]);
  const out = [];
  for (const p of parts) {
    const last = out[out.length - 1];
    if (last && p[0] <= last[1]) last[1] = Math.max(last[1], p[1]); else out.push(p);
  }
  return out;
}

/** Superficie y guardapolvo de una media-pared. */
function faceOfWall(face, i, height) {
  if (face.hs[i].w.closet) return { area: 0, skirting: 0 };
  const h = face.hs[i], w = h.w, H = height ?? wallHeight(w), L = G.geo[w.id].len;
  const seen = visible(face, i), len = Math.max(0, seen[1] - seen[0]);
  const stairs = behindStairs(h, seen);
  let area = (len - stairs.reduce((s, p) => s + p[1] - p[0], 0)) * H;
  const bare = isLoose(w) || w.ext || w.noSkirt?.[h.from === w.a ? "a" : "b"]; // sin guardapolvo
  const only = typeof bare === "number"; // guardapolvo en solo un tramo: los cm escritos
  let skirting = only ? Math.min(bare, len) : bare ? 0 : len;
  for (const o of attachedTo(w.id)) {
    if (!o.kind) continue;
    let sp = span(o);
    if (h.from !== w.a) sp = [L - sp[1], L - sp[0]];
    const width = sp[1] - sp[0], hidden = stairs.reduce((s, p) => s + common(p, sp), 0);
    area -= (width - hidden) * Math.min(openH(o), H);
    if (o.kind !== 'win' && !bare) skirting -= width;
  }
  return { area, skirting };
}

/** m² (en cm²) de una pared suelta por sus dos caras. null si la pared cierra algún espacio. */
export function looseArea(w, height) {
  if (!isLoose(w) || w.ext) return null;
  const face = G.faces[G.faceOf.get(hkey(w.id, w.a))];
  return face.hs.reduce((s, h, i) => (h.w === w ? s + faceOfWall(face, i, height).area : s), 0);
}

/** Área de un polígono dentro de un rectángulo. */
function areaInRect(poly, r) {
  const cut = (P, k, v, keep) => P.flatMap((p, i) => {
    const q = P[(i + 1) % P.length], a = keep * (p[k] - v) >= 0, b = keep * (q[k] - v) >= 0, out = a ? [p] : [];
    if (a !== b) { const t = (v - p[k]) / (q[k] - p[k]); out.push({ x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t }); }
    return out;
  });
  let P = cut(poly, 'x', r.x, 1);
  P = cut(P, 'x', r.x + r.w, -1);
  P = cut(P, 'y', r.y, 1);
  P = cut(P, 'y', r.y + r.h, -1);
  return P.length > 2 ? Math.abs(polyArea(P)) : 0;
}

/** Número de grupo conectado de cada esquina. */
function components() {
  const id = {};
  let k = 0;
  for (const s in G.star) {
    if (id[s]) continue;
    id[s] = ++k;
    const queue = [s];
    while (queue.length) for (const h of G.star[queue.pop()]) if (!id[h.to]) { id[h.to] = k; queue.push(h.to); }
  }
  return id;
}

// Un nombre terminado en "desp" (o des, después) va en la tabla Después, sin esa palabra
const AFTER = /(^|\s)desp?(u[eé]s)?\.?(?=\s|$)/gi;
/** Nombre sin la palabra desp / des / después, como sale en el archivo. */
export const cleanName = (name) => name.replace(AFTER, '').trim();
const isAfter = (name) => name.match(AFTER) !== null;

/**
 * Resumen de cada espacio: [{ id, name, after, floor (cm²), walls (cm²), skirting (cm) }].
 * ext = contorno de paredes exteriores: floor es el techo y walls, la fachada por fuera.
 * Las paredes sueltas que no están dentro de ningún espacio van en una fila propia (loose).
 */
export function summary() {
  const rows = new Map(); // cara -> fila
  const list = roomFaces().sort((p, q) => Number(p.room.id.slice(1)) - Number(q.room.id.slice(1)));
  for (const { room, face } of list) rows.set(face, { id: room.id, ext: isExterior(face), name: room.name || '', after: isAfter(room.name || ''), floor: face.floor, walls: 0, skirting: 0 });
  const comp = components();
  const part = (r) => comp[r.face.hs[0].from];
  // Un espacio sin nombre sigue a los que están unidos a él, o si no, al más cercano con nombre
  const named = list.filter((r) => r.room.name);
  const nearest = (P) => {
    let best = null, bd = Infinity;
    for (const r of named) for (const q of r.face.poly) for (const p of P) { const d = Math.hypot(q.x - p.x, q.y - p.y); if (d < bd) { bd = d; best = r; } }
    return !!best && rows.get(best.face).after;
  };
  for (const r of list) {
    if (r.room.name) continue;
    const joined = named.filter((q) => part(q) === part(r));
    rows.get(r.face).after = joined.length ? joined.some((q) => rows.get(q.face).after) : nearest(r.face.poly);
  }

  // Paredes sueltas fuera de todo espacio: van con el dibujo que tengan más cerca
  const outside = {};
  const addOutside = (h, area) => {
    const after = nearest([doc.nodes[h.from], doc.nodes[h.to]]);
    outside[after] ||= { id: 'loose', loose: true, name: 'Paredes sueltas', after, floor: 0, walls: 0, skirting: 0 };
    outside[after].walls += area;
  };
  const facade = {};
  const addFacade = (h, area) => {
    const after = nearest([doc.nodes[h.from], doc.nodes[h.to]]);
    facade[after] ||= { id: 'facade', ext: true, loose: true, name: 'Fachada', after, floor: 0, walls: 0, skirting: 0 };
    facade[after].walls += area / 2; // una pared exterior cuenta por un solo lado
  };
  // A qué espacio da cada cara: el propio, o el que la rodea si está dibujada adentro
  const owner = new Map();
  for (const face of G.faces) {
    if (rows.has(face)) { owner.set(face, rows.get(face)); continue; }
    const n = face.hs[0].from;
    // Una habitación solo encimada en parte no está "adentro" de la otra
    const test = face.hs.every((h) => isLoose(h.w)) ? [doc.nodes[n]] : face.poly;
    const around = isExterior(face) ? null : list.filter((r) => !isExterior(r.face) && comp[r.face.hs[0].from] !== comp[n] && test.every((p) => pointInPoly(p, r.face.poly)))
      .sort((p, q) => p.face.area - q.face.area)[0];
    if (!around) {
      face.hs.forEach((h, i) => { if (isLoose(h.w) && !h.w.closet) (h.w.ext ? addFacade : addOutside)(h, faceOfWall(face, i).area); });
      continue;
    }
    owner.set(face, rows.get(around.face));
    if (face.hs.some((h) => !isLoose(h.w))) rows.get(around.face).floor += polyArea(clearPoly(face, G.geo)); // negativa: hueco
  }

  for (const [face, row] of owner) {
    face.hs.forEach((h, i) => {
      const r = faceOfWall(face, i);
      row.walls += r.area;
      row.skirting += r.skirting;
    });
  }

  for (const w of wallList()) {
    const t = wallThick(w);
    if (t < VANO_MIN || w.ext) continue;
    const sides = new Set([w.a, w.b].map((n) => owner.get(G.faces[G.faceOf.get(hkey(w.id, n))])).filter(Boolean));
    for (const o of attachedTo(w.id)) {
      if (o.kind !== 'vano') continue;
      const width = span(o)[1] - span(o)[0], H = wallHeight(w), h = Math.min(openH(o), H);
      const inside = 2 * t * h + (openH(o) < H ? t * width : 0);
      for (const row of sides) { row.walls += inside / sides.size; row.floor += (width * t) / sides.size; }
    }
  }

  for (const s of stairList()) {
    if (s.floor !== true) continue;
    for (const { face } of list) if (!isExterior(face)) rows.get(face).floor -= areaInRect(face.clear, s);
  }
  return [...rows.values(), ...Object.values(outside), ...Object.values(facade)].map((r) => ({ ...r, title: cleanName(r.name) || (r.ext ? 'Fachada' : '') })).map((r) => ({ ...r, floor: Math.max(0, r.floor), walls: Math.max(0, r.walls), skirting: Math.max(0, r.skirting) }));
}
