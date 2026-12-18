// Modelo del croquis: esquinas (nodes) y paredes (walls), con historial para deshacer/rehacer.
// Coordenadas en cm. La línea entre dos esquinas es la cara interior de la pared;
// su largo (len) es SIEMPRE el número que escribió el usuario.
import { settings } from './settings.js';

const STORE_KEY = 'croquis.current.v1';

function emptyDoc() {
  return { v: 1, seq: 1, nodes: {}, walls: {}, rooms: {}, texts: {}, openings: {}, marks: {}, stairs: {}, ghosts: {} };
}

export let doc = loadLocal() || emptyDoc();

function loadLocal() {
  try {
    const d = JSON.parse(localStorage.getItem(STORE_KEY));
    return d && d.nodes && d.walls ? complete(d) : null;
  } catch { return null; }
}
/** Agrega lo que le falte a un croquis guardado con una versión anterior. */
function complete(d) {
  for (const k of ['rooms', 'texts', 'openings', 'marks', 'stairs', 'ghosts']) d[k] ||= {};
  return d;
}
/** Cambia el lienzo por otro croquis, o por uno en blanco. Empieza un historial nuevo. */
export function openDoc(d) {
  doc = d ? complete(JSON.parse(JSON.stringify(d))) : emptyDoc();
  undoStack.length = 0;
  redoStack.length = 0;
  clearTimeout(saveTimer);
  localStorage.setItem(STORE_KEY, JSON.stringify(doc));
}

// ---------- Textos libres ----------
export function addText(x, y, text) {
  const id = newId('t');
  doc.texts[id] = { id, x, y, text };
  return id;
}

// ---------- Puertas, ventanas y vanos (openings) y marcas de wincha (marks) ----------
const STD = { door: ['doorW', 'doorH'], win: ['winW', 'winH'], vano: ['vanoW', 'vanoH'], cdoor: ['cdoorW', 'cdoorH'] };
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
export function grab(w) {
  const { A, u } = line(w);
  return attachedTo(w.id).map((o) => {
    // Centro del elemento: decide a qué tramo pertenece si la pared se parte
    const c = o.at + (o.kind ? (0.5 - o.anchor) * openW(o) : o.dir * 0.01);
    return { o, u, P: { x: A.x + u.x * o.at, y: A.y + u.y * o.at }, C: { x: A.x + u.x * c, y: A.y + u.y * c } };
  });
}

/** Pega un elemento a la pared w en el mismo lugar de la hoja donde estaba. */
export function attach({ o, u, P }, w) {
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
export function keepInside(o, L) {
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
  const r = (v) => Math.round(v * 1000) / 1000;
  const other = doc.walls[addWall(m, w.b, r(Math.hypot(B.x - P.x, B.y - P.y)), props)];
  w.b = m;
  w.len = r(Math.hypot(P.x - A.x, P.y - A.y));
  const { A: A0, u, L } = line(w);
  // Guardapolvo de solo un tramo: se reparte sin cambiar el total
  for (const k of ["a", "b"]) {
    const cm = w.noSkirt?.[k];
    if (!(cm > 0) || cm === true) continue;
    const first = Math.min(cm, w.len);
    setSkirt(w, k, first);
    setSkirt(other, k, Math.max(0, r(cm - first)));
  }
  for (const it of items) attach(it, (it.C.x - A0.x) * u.x + (it.C.y - A0.y) * u.y <= L ? w : other);
  return m;
}

/** Mueve una esquina; sus paredes se ajustan y lo pegado a ellas queda en su lugar. */
export function moveNode(id, P) {
  const ws = wallsAt(id).map((w) => ({ w, items: grab(w), L: line(w).L }));
  doc.nodes[id].x = P.x;
  doc.nodes[id].y = P.y;
  for (const { w, items, L } of ws) {
    w.len = Math.round((w.len + line(w).L - L) * 1000) / 1000;
    for (const it of items) attach(it, w);
  }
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
  if (!(same('kind') && same('type') && same('thick') && same('height') && same('mt') && !!p.ext === !!q.ext && !!p.closet === !!q.closet && !!p.twin === !!q.twin) || p.own || q.own) return;
  // El grosor debe ir hacia el mismo lado (q puede estar dibujada en sentido contrario)
  const flip = (p.a === nodeId) === (q.a === nodeId) ? -1 : 1;
  if ((p.off || 0) !== flip * (q.off || 0) || (p.off && Math.abs((p.base || 0) - flip * (q.base || 0)) > 0.01)) return;
  const skirts = ['a', 'b'].map((k) => ({ k, s: p.noSkirt?.[k], z: q.noSkirt?.[flip > 0 ? k : k === 'a' ? 'b' : 'a'] }));
  const partial = (v) => typeof v === 'number';
  if (skirts.some(({ s, z }) => !partial(s) && !partial(z) && !!s !== !!z)) return;
  const far = (w) => (w.a === nodeId ? w.b : w.a);
  const N = doc.nodes[nodeId], P = doc.nodes[far(p)], Q = doc.nodes[far(q)];
  const ux = P.x - N.x, uy = P.y - N.y, vx = Q.x - N.x, vy = Q.y - N.y;
  const cos = (ux * vx + uy * vy) / (Math.hypot(ux, uy) * Math.hypot(vx, vy));
  if (cos > -0.9999) return; // no están alineadas (deben ir en sentidos opuestos)
  // p se extiende hasta el extremo de q
  const items = [...grab(p), ...grab(q)], p0 = { len: p.len };
  if (p.a === nodeId) p.a = far(q); else p.b = far(q);
  p.len = Math.round((p.len + q.len) * 10) / 10;
  const cm = (v, w) => (partial(v) ? v : v ? 0 : w.len);
  const sums = skirts.filter(({ s, z }) => partial(s) || partial(z)).map(({ k, s, z }) => [k, cm(s, p0) + cm(z, q)]);
  for (const [k, n] of sums) setSkirt(p, k, n);
  if (q.fixed) p.fixed = true;
  for (const it of items) attach(it, p);
  delete doc.walls[q.id];
  delete doc.nodes[nodeId];
}

/** Grosor con que se dibuja: el escrito a mano o el estándar. */
// Una línea de closet (closet) no tiene grosor ni suma m² o guardapolvo: solo separa y sostiene sus puertas.
export const wallThick = (w) => w.closet ? 0 : w.thick ?? (w.ext ? stdThick(w.type) : calcThick(w));
/** Grosor con que se mide y calcula: siempre el estándar de su tipo (mt = el mayor, al unir dos tipos). */
// Una pared exterior (ext) se mide por fuera: su línea es la cara de afuera y no descuenta grosor.
export const calcThick = (w) => (w.ext || w.closet ? 0 : w.mt ?? stdThick(w.type));
/**
 * Guardapolvo de una pared por el lado de su media-pared "a" o "b": true = lleva, false = no
 * lleva, número = lleva solo esos cm. En noSkirt se guarda true (nada) o los cm.
 */
export function setSkirt(w, side, has) {
  const s = { ...w.noSkirt };
  if (has === true) delete s[side]; else s[side] = has || true;
  if (s.a || s.b) w.noSkirt = s; else delete w.noSkirt;
}
/** Al juntar dos paredes en una (mismas esquinas), pasa a w los lados sin guardapolvo de x. */
export function mergeSkirt(w, x) {
  for (const k of ["a", "b"]) if (x.noSkirt?.[k]) setSkirt(w, x.a === w.a ? k : k === "a" ? "b" : "a", x.noSkirt[k] === true ? false : x.noSkirt[k]);
}
export const stdThick = (type) => (type === 'albanileria' ? settings.albanileria : settings.tabique);

export function wallHeight(w) {
  if (w.height != null) return w.height;
  return w.kind === 'half' ? settings.halfHeight : settings.wallHeight;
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
