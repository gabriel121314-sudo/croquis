// Modelo del croquis: esquinas (nodes) y paredes (walls), con historial para deshacer/rehacer.
// Coordenadas en cm. La línea entre dos esquinas es la cara interior de la pared;
// su largo (len) es SIEMPRE el número que escribió el usuario.
import { settings } from './settings.js';

const STORE_KEY = 'croquis.current.v1';

function emptyDoc() {
  return { v: 1, seq: 1, nodes: {}, walls: {}, rooms: {}, texts: {}, openings: {}, marks: {} };
}

export let doc = loadLocal() || emptyDoc();

function loadLocal() {
  try {
    const d = JSON.parse(localStorage.getItem(STORE_KEY));
    if (!(d && d.nodes && d.walls)) return null;
    d.rooms ||= {};
    d.texts ||= {};
    d.openings ||= {};
    d.marks ||= {};
    return d;
  } catch { return null; }
}

// ---------- Textos libres ----------
export function addText(x, y, text) {
  const id = newId('t');
  doc.texts[id] = { id, x, y, text };
  return id;
}

// ---------- Puertas, ventanas y vanos (openings) y marcas de wincha (marks) ----------
const STD = { door: ['doorW', 'doorH'], win: ['winW', 'winH'], vano: ['vanoW', 'vanoH'] };
export const openW = (o) => o.w ?? settings[STD[o.kind][0]];
export const openH = (o) => o.h ?? settings[STD[o.kind][1]];

export function addOpening(o) {
  const id = newId('o');
  doc.openings[id] = { ...o, id };
  return id;
}
export function addMark(m) {
  const id = newId('m');
  doc.marks[id] = { ...m, id };
  return id;
}

export const attachedTo = (wallId) => [...Object.values(doc.openings), ...Object.values(doc.marks)].filter((o) => o.wall === wallId);

function line(w) {
  const A = doc.nodes[w.a], B = doc.nodes[w.b];
  const L = Math.hypot(B.x - A.x, B.y - A.y) || 1;
  return { A, L, u: { x: (B.x - A.x) / L, y: (B.y - A.y) / L } };
}

/** Anota dónde está (en la hoja) cada elemento de una pared antes de modificarla. */
function grab(w) {
  const { A, u } = line(w);
  return attachedTo(w.id).map((o) => {
    // Centro del elemento: decide a qué tramo pertenece si la pared se parte
    const c = o.at + (o.kind ? (0.5 - o.anchor) * openW(o) : o.dir * 0.01);
    return { o, u, P: { x: A.x + u.x * o.at, y: A.y + u.y * o.at }, C: { x: A.x + u.x * c, y: A.y + u.y * c } };
  });
}

/** Pega un elemento a la pared w en el mismo lugar de la hoja donde estaba. */
function attach({ o, u, P }, w) {
  const l = line(w);
  if (l.u.x * u.x + l.u.y * u.y < 0) { // la pared nueva va en sentido contrario
    o.side = -o.side;
    if (o.kind) { o.anchor = 1 - o.anchor; o.hinge = o.hinge === 'a' ? 'b' : 'a'; } else o.dir = -o.dir;
  }
  o.wall = w.id;
  o.at = (P.x - l.A.x) * l.u.x + (P.y - l.A.y) * l.u.y;
  keepInside(o, l.L);
}

/** Corrige la posición para que el elemento no se salga de su pared. */
function keepInside(o, L) {
  const w = o.kind ? Math.min(openW(o), L) : 0, k = o.kind ? o.anchor : 0;
  o.at = Math.max(0, Math.min(L - w, o.at - k * w)) + k * w;
}

/**
 * Parte una pared en el punto P (sobre ella) y devuelve la esquina nueva.
 * Ambos tramos conservan tipo, altura y grosor; su largo es el real de cada tramo.
 */
export function splitWall(wallId, P) {
  const w = doc.walls[wallId];
  const items = grab(w);
  const m = addNode(P.x, P.y);
  const { id: _id, a: _a, b: _b, len: _len, ...props } = w;
  const B = doc.nodes[w.b], A = doc.nodes[w.a];
  const r = (v) => Math.round(v * 10) / 10;
  const other = doc.walls[addWall(m, w.b, r(Math.hypot(B.x - P.x, B.y - P.y)), props)];
  w.b = m;
  w.len = r(Math.hypot(P.x - A.x, P.y - A.y));
  const { A: A0, u, L } = line(w);
  for (const it of items) attach(it, (it.C.x - A0.x) * u.x + (it.C.y - A0.y) * u.y <= L ? w : other);
  return m;
}

let saveTimer = null;
export function saveLocal() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => localStorage.setItem(STORE_KEY, JSON.stringify(doc)), 200);
}

export function newId(prefix) { return prefix + doc.seq++; }

export function addNode(x, y) {
  const id = newId('n');
  doc.nodes[id] = { id, x, y };
  return id;
}

export function addWall(a, b, length, opts = {}) {
  const id = newId('w');
  doc.walls[id] = {
    id, a, b, len: length,
    kind: 'full',        // 'full' | 'half' (media altura)
    type: 'tabique',     // 'tabique' | 'albanileria'
    thick: null,         // null = usa el grosor estándar
    height: null,        // null = usa la altura estándar
    ...opts,
  };
  return id;
}

export const wallList = () => Object.values(doc.walls);
export const wallsAt = (nodeId) => wallList().filter((w) => w.a === nodeId || w.b === nodeId);
export const degree = (nodeId) => wallsAt(nodeId).length;

export function deleteWall(id) {
  const w = doc.walls[id];
  if (!w) return;
  for (const o of attachedTo(id)) { delete doc.openings[o.id]; delete doc.marks[o.id]; }
  delete doc.walls[id];
  for (const n of [w.a, w.b]) {
    if (!degree(n)) delete doc.nodes[n];
    else rejoin(n);
  }
}

/**
 * Si en una esquina quedan solo dos paredes alineadas e iguales (tramos de una
 * pared que estaba partida), se vuelven a unir en una sola pared.
 */
export function rejoin(nodeId) {
  const ws = wallsAt(nodeId);
  if (ws.length !== 2) return;
  const [p, q] = ws;
  const same = (k) => p[k] === q[k];
  if (!(same('kind') && same('type') && same('thick') && same('height'))) return;
  const far = (w) => (w.a === nodeId ? w.b : w.a);
  const N = doc.nodes[nodeId], P = doc.nodes[far(p)], Q = doc.nodes[far(q)];
  const ux = P.x - N.x, uy = P.y - N.y, vx = Q.x - N.x, vy = Q.y - N.y;
  const cos = (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy));
  if (cos > -0.9999) return; // no están alineadas (deben ir en sentidos opuestos)
  // p se extiende hasta el extremo de q
  const items = [...grab(p), ...grab(q)];
  if (p.a === nodeId) p.a = far(q); else p.b = far(q);
  p.len = Math.round((p.len + q.len) * 10) / 10;
  if (q.fixed) p.fixed = true;
  for (const it of items) attach(it, p);
  delete doc.walls[q.id];
  delete doc.nodes[nodeId];
}

export function wallThick(w) {
  if (w.thick != null) return w.thick;
  return stdThick(w.type);
}
export const stdThick = (type) => (type === 'albanileria' ? settings.albanileria : settings.tabique);

export function wallHeight(w) {
  if (w.height != null) return w.height;
  return w.kind === 'half' ? settings.halfHeight : settings.wallHeight;
}

/**
 * Cambia el largo de una pared moviendo una de sus esquinas a lo largo de la pared.
 * Las paredes vecinas de la esquina movida se ajustan (largo/ángulo) para seguir unidas.
 * (En la etapa 5 se agregan el candado y la pregunta de qué esquina dejar fija.)
 */
export function setWallLength(w, L) {
  const moving = movableEnd(w);
  if (!moving) return;
  const fixed = moving === w.a ? w.b : w.a;
  const before = wallsAt(moving).map((o) => ({ o, L: line(o).L }));  const F = doc.nodes[fixed], P = doc.nodes[moving];
  const d = Math.hypot(P.x - F.x, P.y - F.y) || 1;
  P.x = F.x + ((P.x - F.x) / d) * L;
  P.y = F.y + ((P.y - F.y) / d) * L;
  w.len = L;
  for (const o of wallsAt(moving)) {
    if (o.id === w.id) continue;
    const A = doc.nodes[o.a], B = doc.nodes[o.b];
    o.len = Math.round(Math.hypot(B.x - A.x, B.y - A.y) * 10) / 10;
  }
  // Puertas y ventanas conservan su distancia a la esquina que no se movió
  for (const { o, L: L0 } of before) {
    const L1 = line(o).L;
    for (const it of attachedTo(o.id)) {
      if (o.a === moving) it.at += L1 - L0;
      keepInside(it, L1);
    }
  }
}

/** Esquina que se mueve al cambiar el largo, o null si el candado lo impide. */
export function movableEnd(w) {
  if (w.fixed) return null;
  const order = degree(w.b) > 1 && degree(w.a) === 1 ? [w.a, w.b] : [w.b, w.a];
  return order.find((n) => !wallsAt(n).some((o) => o.fixed)) || null;
}

// ---------- Historial ----------
const undoStack = [];
const redoStack = [];
const LIMIT = 300;

/** Llamar ANTES de modificar el croquis. */
export function checkpoint() {
  undoStack.push(JSON.stringify(doc));
  if (undoStack.length > LIMIT) undoStack.shift();
  redoStack.length = 0;
}
export function undo() {
  if (!undoStack.length) return false;
  redoStack.push(JSON.stringify(doc));
  doc = JSON.parse(undoStack.pop());
  saveLocal();
  return true;
}
export function redo() {
  if (!redoStack.length) return false;
  undoStack.push(JSON.stringify(doc));
  doc = JSON.parse(redoStack.pop());
  saveLocal();
  return true;
}
export const canUndo = () => undoStack.length > 0;
export const canRedo = () => redoStack.length > 0;
