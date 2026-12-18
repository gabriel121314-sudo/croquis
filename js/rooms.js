// Habitaciones: espacios cerrados detectados automáticamente, con nombre propio.
// Cada habitación guardada recuerda las "medias paredes" de su contorno (keys);
// así se reconoce aunque cambien medidas, y se detecta cuando dos espacios se juntan.
import { doc, newId } from './model.js';
import { G, hkey } from './topology.js';

/**
 * Sincroniza doc.rooms con los espacios cerrados actuales.
 * Devuelve las habitaciones nuevas (aún sin preguntar su nombre).
 */
//
// Campos de una habitación: own = nombre que le puso el usuario; name = nombre que se
// muestra (own, o los nombres combinados con "y" si quedó unida a otra).
// Una habitación que deja de estar cerrada no se borra: queda "dormida" con su nombre
// y vuelve a aparecer si su espacio se cierra otra vez (o si se separa de la otra).
export function syncRooms() {
  const faces = G.faces.filter((f) => f.inner);
  const rooms = Object.values(doc.rooms);

  // Cada habitación guardada va al espacio con el que comparte más contorno.
  const byFace = new Map();
  for (const r of rooms) {
    if (r.own == null) r.own = r.name || '';
    const set = new Set(r.keys || []);
    let best = null, bestOv = 0;
    for (const f of faces) {
      let ov = 0;
      for (const k of f.keys) if (set.has(k)) ov++;
      if (ov > bestOv) { bestOv = ov; best = f; }
    }
    if (!best) { r.dormant = true; r.faceKey = null; continue; }
    if (!byFace.has(best)) byFace.set(best, []);
    byFace.get(best).push(r);
  }

  // Espacio separado con una linea de closet: la parte grande conserva su nombre y la chica es el closet
  const closets = new Set();
  for (const f of faces) {
    if (byFace.has(f)) continue;
    for (const h of f.hs) {
      const big = h.w.closet && G.faces[G.faceOf.get(hkey(h.w.id, h.to))], rs = big && big !== f && byFace.get(big);
      if (rs?.length !== 1) continue;
      if (big.area >= f.area) { closets.add(f); break; }
      const keys = new Set(rs[0].keys);
      if (!f.keys.some((k) => keys.has(k))) continue;
      byFace.delete(big);
      byFace.set(f, rs);
      closets.add(big);
      break;
    }
  }

  const created = [];
  for (const f of faces) {
    const rs = byFace.get(f) || [];
    if (!rs.length) {
      const id = newId('r');
      doc.rooms[id] = { id, name: '', own: '', asked: false, keys: f.keys, faceKey: f.keys[0] };
      if (isExterior(f)) Object.assign(doc.rooms[id], { name: 'Fachada', own: 'Fachada', asked: true });
      if (closets.has(f) || f.hs.every((h) => h.w.closet)) Object.assign(doc.rooms[id], { name: 'Closet', own: 'Closet', asked: true });
      created.push(doc.rooms[id]);
      continue;
    }
    rs.sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)));
    const keep = rs[0];
    keep.dormant = false;
    keep.faceKey = f.keys[0];
    keep.members = rs.map((r) => r.id);
    if (rs.length > 1) {
      // Varios espacios quedaron unidos: un solo espacio con los nombres combinados
      // (o el nombre que se le haya puesto al espacio unido).
      keep.name = keep.mergedName || rs.map((r) => r.own).filter(Boolean).join(' y ');
      keep.asked = rs.some((r) => r.asked);
      for (const r of rs.slice(1)) { r.dormant = true; r.faceKey = null; }
      // Cada una conserva su propio contorno para poder separarse después.
    } else {
      keep.mergedName = null;
      keep.name = keep.own;
      keep.keys = f.keys;
    }
  }
  return created;
}

/** Contorno hecho solo con paredes exteriores. */
export const isExterior = (face) => face.hs.every((h) => h.w.ext);

/** Cambia el nombre que el usuario le dio a una habitación. */
export function setRoomName(room, text) {
  if (room.members?.length > 1) room.mergedName = text; // nombre del espacio unido
  else room.own = text;
  room.name = text;
}

/** Habitaciones visibles con su espacio actual: [{ room, face }]. */
export function roomFaces() {
  const out = [];
  for (const r of Object.values(doc.rooms)) {
    if (r.dormant || !r.faceKey) continue;
    const idx = G.faceOf.get(r.faceKey);
    const face = idx != null ? G.faces[idx] : null;
    if (face && face.inner) out.push({ room: r, face });
  }
  return out;
}

export function pointInPoly(p, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Habitación (la más chica) que contiene el punto. */
export function roomAt(p) {
  let best = null;
  for (const rf of roomFaces()) {
    if (pointInPoly(p, rf.face.poly) && (!best || rf.face.area < best.face.area)) best = rf;
  }
  return best;
}

/** Punto central del espacio para poner nombre y área (siempre dentro del espacio). */
export function roomCenter(poly) {
  let A = 0, cx = 0, cy = 0;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const p = poly[j], q = poly[i];
    const c = p.x * q.y - q.x * p.y;
    A += c; cx += (p.x + q.x) * c; cy += (p.y + q.y) * c;
  }
  if (Math.abs(A) < 1e-9) return poly[0];
  const c = { x: cx / (3 * A), y: cy / (3 * A) };
  if (pointInPoly(c, poly)) return c;
  // Forma irregular (ej. en L): centro del tramo horizontal más ancho a esa altura
  const xs = [];
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > c.y) !== (b.y > c.y)) xs.push(a.x + ((c.y - a.y) * (b.x - a.x)) / (b.y - a.y));
  }
  xs.sort((m, n) => m - n);
  let bx = c.x, bw = -1;
  for (let i = 0; i + 1 < xs.length; i += 2) {
    if (xs[i + 1] - xs[i] > bw) { bw = xs[i + 1] - xs[i]; bx = (xs[i] + xs[i + 1]) / 2; }
  }
  return { x: bx, y: c.y };
}
