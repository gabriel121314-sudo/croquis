// Copiar una parte del croquis (o todo) y pegarla en otro lugar de la misma hoja, para
// mostrar un "antes" y un "después". La copia es independiente del original.
import { doc, newId, wallList } from './model.js';
import { G } from './topology.js';
import { roomFaces } from './rooms.js';
import { stairList, stairCenter } from './stairs.js';

const center = (b) => ({ x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2 });
const within = (p, r) => p.x >= r.x0 && p.x <= r.x1 && p.y >= r.y0 && p.y <= r.y1;
const rectPoly = (s) => [{ x: s.x, y: s.y }, { x: s.x + s.w, y: s.y }, { x: s.x + s.w, y: s.y + s.h }, { x: s.x, y: s.y + s.h }];
const boxOf = (P) => ({ x0: Math.min(...P.map((p) => p.x)), x1: Math.max(...P.map((p) => p.x)), y0: Math.min(...P.map((p) => p.y)), y1: Math.max(...P.map((p) => p.y)) });

/** Lo que queda dentro del recuadro (o todo, sin recuadro): { walls, stairs, texts, box, polys } o null. */
export function pickArea(r) {
  const all = (p) => !r || within(p, r);
  const walls = wallList().filter((w) => all(doc.nodes[w.a]) && all(doc.nodes[w.b])).map((w) => w.id);
  const stairs = stairList().filter((s) => all(stairCenter(s))).map((s) => s.id);
  const texts = Object.values(doc.texts).filter(all).map((t) => t.id);
  const polys = [...walls.map((id) => G.geo[id].poly), ...stairs.map((id) => rectPoly(doc.stairs[id]))];
  const pts = [...polys.flat(), ...texts.map((id) => doc.texts[id])];
  return pts.length ? { walls, stairs, texts, polys, box: boxOf(pts) } : null;
}

/** Corrimiento para dejar la copia centrada en un punto. */
export function shiftTo(sel, p) {
  const c = center(sel.box);
  return { x: p.x - c.x, y: p.y - c.y };
}

/** ¿La copia quedaría encima de algo ya dibujado? */
export function covers(sel, d) {
  const b = { x0: sel.box.x0 + d.x, x1: sel.box.x1 + d.x, y0: sel.box.y0 + d.y, y1: sel.box.y1 + d.y };
  return [...Object.values(G.geo).map((g) => g.poly), ...stairList().map(rectPoly)]
    .map(boxOf).some((q) => q.x0 < b.x1 && q.x1 > b.x0 && q.y0 < b.y1 && q.y1 > b.y0);
}

/** Pega una copia corrida en d. Los candados no se copian, para poder modificarla. */
export function paste(sel, d) {
  const nodes = new Map(), walls = new Map();
  const node = (id) => {
    if (!nodes.has(id)) {
      const n = newId('n');
      doc.nodes[n] = { id: n, x: doc.nodes[id].x + d.x, y: doc.nodes[id].y + d.y };
      nodes.set(id, n);
    }
    return nodes.get(id);
  };
  const rooms = roomFaces(); // antes de agregar nada
  for (const id of sel.walls) {
    const n = newId('w'), { fixed: _fixed, ...w } = doc.walls[id];
    doc.walls[n] = { ...w, id: n, a: node(w.a), b: node(w.b) };
    walls.set(id, n);
  }
  for (const o of Object.values(doc.openings)) {
    if (!walls.has(o.wall)) continue;
    const id = newId('o');
    doc.openings[id] = { ...o, id, wall: walls.get(o.wall) };
  }

  // Las habitaciones copiadas completas llevan su nombre
  const keyOf = (k) => { const [w, n] = k.split('>'); return walls.has(w) && nodes.has(n) ? `${walls.get(w)}>${nodes.get(n)}` : null; };
  for (const { room, face } of rooms) {
    if (!face.hs.every((h) => walls.has(h.w.id))) continue;
    for (const id of new Set([room.id, ...(room.members || [])])) {
      const r = doc.rooms[id];
      const keys = (r?.keys || []).map(keyOf).filter(Boolean);
      if (!keys.length) continue;
      const n = newId('r');
      doc.rooms[n] = { id: n, name: r.name, own: r.own, mergedName: r.mergedName || null, asked: true, keys, faceKey: null };
    }
  }

  const groups = new Map();
  for (const id of sel.stairs) {
    const { fixed: _fixed, ...s } = doc.stairs[id], n = newId('s');
    if (s.group && !groups.has(s.group)) groups.set(s.group, newId('g'));
    doc.stairs[n] = { ...s, id: n, x: s.x + d.x, y: s.y + d.y, group: s.group ? groups.get(s.group) : null };
  }
  for (const id of sel.texts) {
    const t = doc.texts[id], n = newId('t');
    doc.texts[n] = { ...t, id: n, x: t.x + d.x, y: t.y + d.y };
  }
}
