// Mover una habitación completa sin deformar nada: ni ella ni sus vecinas.
import { doc, addNode, addWall, addOpening, attachedTo, rejoin, calcThick } from './model.js';
import { G, hkey, sideOffsets, setFace } from './topology.js';
import { pointInPoly } from './rooms.js';

/**
 * Agrupa las paredes que no son del contorno según cómo se conectan entre sí
 * (sin pasar por las esquinas del contorno).
 */
function otherGroups(contourWalls, contourNodes) {
  const groups = [];
  const seen = new Set();
  for (const id in G.geo) {
    if (contourWalls.has(id) || seen.has(id)) continue;
    const walls = new Set([id]), nodes = new Set();
    const queue = [G.geo[id].w];
    seen.add(id);
    let attached = false;
    while (queue.length) {
      const w = queue.pop();
      for (const n of [w.a, w.b]) {
        if (contourNodes.has(n)) { attached = true; continue; }
        nodes.add(n);
        for (const h of G.star[n]) {
          if (seen.has(h.w.id)) continue;
          seen.add(h.w.id);
          walls.add(h.w.id);
          queue.push(h.w);
        }
      }
    }
    groups.push({ walls, nodes, attached });
  }
  return groups;
}

const isInner = (key) => !!G.faces[G.faceOf.get(key)]?.inner;

/** Qué se mueve junto con la habitación y qué paredes se quedan en su lugar. */
function plan(face) {
  const contourWalls = new Set(face.hs.map((h) => h.w.id));
  const contourNodes = new Set(face.hs.map((h) => h.from));
  const shared = new Set(); // paredes que también son de otra habitación
  for (const h of face.hs) {
    const back = hkey(h.w.id, h.to);
    if (G.faces[G.faceOf.get(back)] !== face && isInner(back)) shared.add(h.w.id);
  }
  const moving = new Set([...contourWalls].filter((id) => !shared.has(id)));
  const staying = new Set(shared);
  const nodes = new Set(contourNodes);
  for (const g of otherGroups(contourWalls, contourNodes)) {
    const hasRoom = [...g.walls].some((id) => isInner(hkey(id, doc.walls[id].a)) || isInner(hkey(id, doc.walls[id].b)));
    const carry = g.attached
      ? !hasRoom // pared suelta que sale de esta habitación: va con ella
      : [...g.nodes].every((n) => pointInPoly(doc.nodes[n], face.poly)); // dibujado adentro por completo
    for (const id of g.walls) if (carry || g.attached) (carry ? moving : staying).add(id);
    if (carry) g.nodes.forEach((n) => nodes.add(n));
  }
  return { contourWalls, contourNodes, shared, moving, staying, nodes };
}

/**
 * Suelta la habitación de sus vecinas: las esquinas comunes se duplican y cada
 * habitación queda con su propia copia de la pared que compartían.
 * Devuelve true si hubo que separar algo.
 */
export function detachRoom(face) {
  const { contourNodes, shared, moving, staying } = plan(face);
  const copy = new Map(); // esquina original -> copia que se va con la habitación
  for (const id of staying) {
    const w = doc.walls[id];
    for (const n of [w.a, w.b]) {
      if (contourNodes.has(n) && !copy.has(n)) copy.set(n, addNode(doc.nodes[n].x, doc.nodes[n].y));
    }
  }
  if (!copy.size) return false;

  const at = (n) => copy.get(n) || n;
  const keyMap = new Map();
  for (const id of moving) {
    const w = doc.walls[id];
    for (const n of [w.a, w.b]) if (copy.has(n)) keyMap.set(hkey(id, n), hkey(id, copy.get(n)));
    w.a = at(w.a);
    w.b = at(w.b);
  }
  for (const id of shared) {
    const w = doc.walls[id], { a, b, len } = w;
    const h = face.hs.find((e) => e.w.id === id), sideA = h.from === a;
    const { o1, o2 } = sideOffsets(w, calcThick(w)), own = w.own || {};
    delete w.own;
    delete w.mt;
    const { id: _id, a: _a, b: _b, len: _len, ...props } = w;
    // Cada habitación recupera su pared como era, sin que se mueva su cara interior
    Object.assign(props, own[sideA ? 'a' : 'b']);
    Object.assign(w, own[sideA ? 'b' : 'a']);
    setFace(props, sideA, sideA ? o2 : -o1);
    setFace(w, !sideA, sideA ? -o1 : o2);
    const nid = addWall(at(a), at(b), len, props);
    // Cada copia del muro conserva sus puertas, ventanas y vanos
    for (const o of attachedTo(id)) if (o.kind) addOpening({ ...o, wall: nid });
    // Solo el lado de esta habitación pasa a la copia; el otro lado sigue siendo de la vecina.
    keyMap.set(hkey(id, h.from), hkey(nid, at(h.from)));
  }
  // Las habitaciones recuerdan su contorno: se actualiza para no perder sus nombres.
  for (const r of Object.values(doc.rooms)) r.keys = (r.keys || []).map((k) => keyMap.get(k) || k);

  // Una pared que estaba partida solo por la vecina vuelve a ser una sola.
  for (const [orig, dup] of copy) { rejoin(orig); rejoin(dup); }
  return true;
}

/** Una habitación con alguna pared o esquina fijada no se mueve. */
export function isRoomFixed(face) {
  const { contourWalls, contourNodes, moving } = plan(face);
  return [...contourWalls, ...moving].some((id) => doc.walls[id].fixed) || [...contourNodes].some((n) => doc.nodes[n].fixed);
}

/** Esquinas que se mueven con la habitación. */
export const movingNodes = (face) => [...plan(face).nodes];
