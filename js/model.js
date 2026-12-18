// Modelo del croquis: esquinas (nodes) y paredes (walls), con historial para deshacer/rehacer.
// Coordenadas en cm. La línea entre dos esquinas es la cara interior de la pared;
// su largo (len) es SIEMPRE el número que escribió el usuario.
import { settings } from './settings.js';

const STORE_KEY = 'croquis.current.v1';

function emptyDoc() {
  return { v: 1, seq: 1, nodes: {}, walls: {} };
}

export let doc = loadLocal() || emptyDoc();

function loadLocal() {
  try {
    const d = JSON.parse(localStorage.getItem(STORE_KEY));
    return d && d.nodes && d.walls ? d : null;
  } catch { return null; }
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
  delete doc.walls[id];
  for (const n of [w.a, w.b]) if (!degree(n)) delete doc.nodes[n];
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
  let fixed = w.a, moving = w.b;
  if (degree(w.b) > 1 && degree(w.a) === 1) { fixed = w.b; moving = w.a; }
  const F = doc.nodes[fixed], P = doc.nodes[moving];
  const d = Math.hypot(P.x - F.x, P.y - F.y) || 1;
  P.x = F.x + ((P.x - F.x) / d) * L;
  P.y = F.y + ((P.y - F.y) / d) * L;
  w.len = L;
  for (const o of wallsAt(moving)) {
    if (o.id === w.id) continue;
    const A = doc.nodes[o.a], B = doc.nodes[o.b];
    o.len = Math.round(Math.hypot(B.x - A.x, B.y - A.y) * 10) / 10;
  }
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
