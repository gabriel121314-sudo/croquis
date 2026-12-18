// Croquis de terreno: interfaz, herramientas y gestos.
import * as M from './model.js';
import { view, applyView, toWorld, screenPoint, setScaleAround, zoomAt, fitTo } from './view.js';
import { render, px, labelSize } from './render.js';
import { G, hkey, wallAt, rebuild, bodyAt, bodyAcross } from './topology.js';
import { syncRooms, roomAt, roomFaces, setRoomName, isExterior } from './rooms.js';
import { detachRoom, movingNodes, isRoomFixed } from './move.js';
import { NAMES, span, freeSpot, maxWidth, openingAt, markAt, draftAt, runFor, markOn, markPoint, local } from './openings.js';
import { choices, movable, canChooseShift, applyLength, takeState, putState } from './resize.js';
import { normalize, snapRoom, fuse, eraseWall, ghostAt, ghostList, restoreGhost } from './join.js';
import { stairList, groupOf, stairCenter, addStair, stairAt, joinTouching, separate, deleteStair, resizeStair, turnStair, snapStairs, stairCorners, stairEdgeAt, freeSide } from './stairs.js';
import { looseArea } from './calc.js';
import { buildPdf } from './pdf.js';
import { pieceAt, uniteCrossings, joinInside } from './cross.js';
import { pullGroup, attachGroup } from './attach.js';
import { pickArea, shiftTo, covers, paste } from './copy.js';
import { putSketch, getSketch, deleteSketch, listSketches } from './store.js';
import { buildToolbar, setButton, toolbarWidth } from './toolbar.js';
import { openMeasureDialog, openTextDialog, openListDialog, isDialogOpen, closeDialog } from './dialog.js';
import { settings, saveSettings, prefs, savePrefs } from './settings.js';
import { ICONS } from './icons.js';
import { dist, sub, add, mul, norm, rotate, cross, deg, rad, projSeg } from './geom.js';
import { fmtLen, fmtArea } from './format.js';

const svg = document.getElementById('canvas');
const hintEl = document.getElementById('hint');
const toastEl = document.getElementById('toast');

const ROOM_NAMES = ['Living', 'Comedor', 'Cocina', 'Dormitorio', 'Baño', 'Pasillo', 'Oficina', 'Logia', 'Terraza', 'Bodega',
  'Hall', 'Recibidor', 'Closet', 'Walking closet', 'Despensa', 'Balcón', 'Patio trasero', 'Patio delantero'];

// ---------------- Estado de la interfaz ----------------
const ui = {
  tool: 'wall',        // 'wall' | 'half' | 'erase' | 'text' | 'door' | 'win' | 'vano' | 'tape' | 'rotate' | 'lock' | 'copy' | null (mover)
  preview: null,
  eraseTarget: null,
  erasePiece: null,    // tramo entre cruces que borraría la goma
  copyRect: null,      // recuadro de lo que se va a copiar
  paste: null,         // copia por pegar: { sel, d, bad }
  selected: null,      // paredes (ids) con su panel abierto
  anchor: null,        // esquina que queda fija al cambiar un largo
  draft: null,         // puerta/ventana/vano que se está por poner
  editing: null,       // copia con los cambios del que tiene su panel abierto
  selectedRoom: null,  // habitación resaltada (al moverla o nombrarla)
};

function redraw() { render(ui); updateButtons(); }

function setHint(text) {
  hintEl.hidden = !text;
  hintEl.textContent = text || '';
}

let toastTimer;
function toast(text) {
  toastEl.textContent = text;
  toastEl.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toastEl.hidden = true), 2000);
}

/** Tras cualquier cambio: detecta espacios, guarda y dibuja. Pregunta el nombre de espacios nuevos. */
function changed({ prompt = true } = {}) {
  rebuild();
  const created = syncRooms();
  M.saveLocal();
  autosave();
  redraw();
  if (prompt) askNames(created);
  else created.forEach((r) => (r.asked = true));
}

// ---------------- Nombres de espacios ----------------
const nameQueue = [];
function askNames(rooms) {
  nameQueue.push(...rooms.filter((r) => !r.asked));
  nextName();
}
function nextName() {
  if (isDialogOpen()) return;
  const r = nameQueue.shift();
  if (!r) return;
  if (!M.doc.rooms[r.id]) return nextName();
  r.asked = true; // solo se pregunta una vez por espacio
  M.saveLocal();
  renameRoom(r.id, true);
}

function renameRoom(roomId, isNew = false) {
  const r = M.doc.rooms[roomId];
  if (!r) return;
  ui.selectedRoom = roomId;
  render(ui);
  setHint(isNew ? 'Se formó un espacio cerrado' : '');
  openTextDialog({
    title: isNew ? '¿Qué espacio es?' : 'Nombre del espacio',
    value: r.name,
    chips: ROOM_NAMES,
    okLabel: 'Guardar',
    cancelLabel: isNew ? 'Después' : 'Cancelar',
    onOk: (text) => {
      ui.selectedRoom = null;
      if (M.doc.rooms[roomId] && text !== r.name) {
        M.checkpoint();
        setRoomName(M.doc.rooms[roomId], text);
      }
      toolHint();
      changed({ prompt: false });
      nextName();
    },
    onCancel: () => { ui.selectedRoom = null; toolHint(); redraw(); nextName(); },
  });
}

// ---------------- Barras ----------------
let buttons;
function setupToolbar() {
  buttons = buildToolbar({
    left: [
      { id: 'hand', label: 'Mover', icon: 'hand', kind: 'tool' },
      { id: 'wall', label: 'Pared', icon: 'wall', kind: 'tool' },
      { id: 'half', label: 'Media altura', icon: 'half', kind: 'tool' },
      { id: 'room', label: 'Habitación', icon: 'room', kind: 'tool' },
      { id: 'ext', label: 'Exterior', icon: 'ext', kind: 'tool' },
      { id: 'door', label: 'Puerta', icon: 'door', kind: 'tool' },
      { id: 'win', label: 'Ventana', icon: 'window', kind: 'tool' },
      { id: 'vano', label: 'Vano', icon: 'vano', kind: 'tool' },
      { id: 'closet', label: 'Closet', icon: 'closet', kind: 'tool' },
      { id: 'cdoor', label: 'Puerta closet', icon: 'cdoor', kind: 'tool' },
      { id: 'tape', label: 'Flexómetro', icon: 'tape', kind: 'tool' },
      { id: 'stairs', label: 'Escalera', icon: 'stairs', kind: 'tool' },
      { id: 'text', label: 'Texto', icon: 'text', kind: 'tool' },
      { id: 'rotate', label: 'Girar 90°', icon: 'rotate', kind: 'tool' },
      { id: 'lock', label: 'Candado', icon: 'lock', kind: 'tool' },
      { id: 'copy', label: 'Copiar', icon: 'copy', kind: 'tool' },
      { id: 'erase', label: 'Goma', icon: 'eraser', kind: 'tool' },
    ],
    topItems: [
      { id: 'undo', label: 'Deshacer', icon: 'undo', kind: 'action', onClick: doUndo },
      { id: 'redo', label: 'Rehacer', icon: 'redo', kind: 'action', onClick: doRedo },
      { sep: true },
      { id: 'type', label: '', kind: 'action', onClick: toggleType },
      { id: 'unit', label: '', kind: 'action', onClick: toggleUnit },
      { id: 'snap', label: '', kind: 'action', onClick: toggleSnap },
      { id: 'fit', label: 'Encuadrar', icon: 'fit', kind: 'action', onClick: fitAll },
      { id: 'clients', label: 'Clientes', icon: 'clients', kind: 'action', onClick: openClients },
      { id: 'save', label: 'Guardar', icon: 'save', kind: 'action', onClick: () => openSave() },
      { id: 'std', label: 'Estándar', icon: 'settings', kind: 'action', onClick: openStandards },
    ],
    onTool: (id) => {
      if (id === 'room' || id === 'stairs' || id === 'ext' || id === 'closet') return startRect(id);
      setTool(id === 'hand' ? null : id);
    },
  });
}

function updateButtons() {
  if (!buttons) return;
  buttons.hand.classList.toggle('active', ui.tool === null);
  buttons.closet.classList.toggle('active', ui.tool === 'closet' || ui.tool === 'closetwall');
  buttons.ext.classList.toggle('active', ui.tool === 'ext' || ui.tool === 'extwall');
  for (const t of ['wall', 'half', 'room', 'door', 'win', 'vano', 'cdoor', 'tape', 'stairs', 'text', 'rotate', 'lock', 'copy', 'erase']) buttons[t].classList.toggle('active', ui.tool === t);
  buttons.undo.disabled = !M.canUndo();
  buttons.redo.disabled = !M.canRedo();
  const alb = prefs.wallType === 'albanileria';
  setButton(buttons.type, alb ? ICONS.typeAlb : ICONS.typeTab, alb ? 'Albañilería' : 'Tabique');
  setButton(buttons.unit, `<span class="unit-icon">${prefs.unit}</span>`, 'Unidad');
  setButton(buttons.snap, prefs.snapAngle ? ICONS.snapOn : ICONS.snapOff, prefs.snapAngle ? 'Ángulo 15°' : 'Ángulo libre');
}

function setTool(t) {
  wallTool.reset();
  copyTool.reset();
  ui.tool = t;
  ui.eraseTarget = null;
  ui.draft = null;
  toolHint();
  redraw();
}

function toolHint() {
  if (['wall', 'half', 'extwall', 'closetwall'].includes(ui.tool)) {
    const pre = ui.tool === 'half' ? 'Media altura: ' : ui.tool === 'extwall' ? 'Pared exterior: ' : ui.tool === 'closetwall' ? 'Línea de closet: ' : '';
    setHint(pre + (wallTool.pending?.firstDone
      ? 'toca el punto final de la pared'
      : 'toca o arrastra desde el inicio hasta el final. Los círculos son las esquinas; también puedes partir de una marca.').replace(/^./, (c) => (pre ? c : c.toUpperCase())));
  } else if (ui.tool === 'erase') setHint(ghostList().length ? 'Toca lo que quieres borrar, o un tramo punteado para recuperarlo' : 'Toca lo que quieres borrar');
  else if (NAMES[ui.tool]) setHint(`${NAMES[ui.tool]}: toca la pared donde va, o una marca del flexómetro`);
  else if (ui.tool === 'tape') setHint('Toca la pared, cerca de la esquina desde donde quieres medir');
  else if (ui.tool === 'rotate') setHint('Toca dentro de una habitación, o una escalera, para girarla 90°');
  else if (ui.tool === 'lock') setHint('Toca una esquina o una pared para fijarla o soltarla. Toca dentro de una habitación para fijarla completa.');
  else if (ui.tool === 'copy') setHint(ui.paste ? 'Toca un lugar libre de la hoja para pegar la copia' : 'Encierra con el dedo lo que quieres copiar, o da un toque para copiar todo el croquis');
  else if (ui.tool === 'text') setHint('Toca donde quieres poner un texto, o arrastra uno para moverlo');
  else setHint('Arrastra una habitación, escalera o texto para moverlo. Deja el dedo apretado para editar.');
}

function doUndo() { closeDialog(true); wallTool.reset(); copyTool.reset(); if (M.undo()) { toolHint(); changed({ prompt: false }); } }
function doRedo() { closeDialog(true); wallTool.reset(); copyTool.reset(); if (M.redo()) { toolHint(); changed({ prompt: false }); } }

function toggleSnap() {
  prefs.snapAngle = !prefs.snapAngle;
  savePrefs();
  toast(prefs.snapAngle ? 'Las paredes nuevas se ajustan cada 15°' : 'Ángulo libre');
  updateButtons();
}

function toggleType() {
  prefs.wallType = prefs.wallType === 'tabique' ? 'albanileria' : 'tabique';
  savePrefs();
  toast(prefs.wallType === 'tabique' ? 'Paredes nuevas: tabique' : 'Paredes nuevas: albañilería');
  updateButtons();
}

function toggleUnit() {
  prefs.unit = prefs.unit === 'cm' ? 'm' : 'cm';
  savePrefs();
  toast(prefs.unit === 'cm' ? 'Largos en centímetros' : 'Largos en metros');
  redraw();
}

const allPoints = () => [...Object.values(M.doc.nodes), ...stairList().flatMap((s) => [{ x: s.x, y: s.y }, { x: s.x + s.w, y: s.y + s.h }])];
function fitAll() {
  fitTo(allPoints(), toolbarWidth());
  applyView();
  redraw();
}

// ---------------- Búsquedas ----------------
const TOUCH_PX = 28; // radio de toque generoso para el dedo
const CORNER_PX = 42; // las esquinas atraen el dedo desde más lejos

function findNode(wp, maxPx = CORNER_PX) {
  let best = null, bd = px(maxPx);
  for (const n of Object.values(M.doc.nodes)) {
    const d = Math.min(dist(n, wp), dist(G.center[n.id] || n, wp));
    if (d < bd) { bd = d; best = n; }
  }
  return best;
}

/**
 * Punto que atrae el inicio o el final de una pared: la esquina o la marca del flexómetro
 * más cercana al dedo. Devuelve { id, x, y, mark? }.
 */
function findAnchor(wp) {
  const n = findNode(wp), m = markAt(wp, px(CORNER_PX));
  const near = n ? Math.min(dist(n, wp), dist(G.center[n.id] || n, wp)) : Infinity;
  const c = stairCorners().map((q) => ({ ...q, stair: true, d: dist(q, wp) })).sort((p, q) => p.d - q.d)[0];
  if (c && c.d < px(CORNER_PX) && c.d < near && !(m && dist(markPoint(m), wp) <= c.d)) return n && dist(c, n) < CLOSE_CM ? n : c;
  if (!m) return n;
  const P = markPoint(m);
  if (n && (dist(P, n) < 2 || near < dist(P, wp))) return n;
  return { id: m.id, x: P.x, y: P.y, mark: m };
}
/** Lo que tapa la pared o la esquina de llegada, mirando en la dirección dir. */
const anchorBody = (t, dir) => (t.stair ? 0 : t.mark ? bodyAcross(G.geo[t.mark.wall], dir) : bodyAt(t.id, dir));

const findWall = (wp) => wallAt(wp, px(20));

/** Pared única que llega a un extremo libre, y su dirección de llegada. */
function endInfo(nodeId) {
  const ws = M.wallsAt(nodeId);
  if (ws.length !== 1) return null;
  const w = ws[0];
  const other = M.doc.nodes[w.a === nodeId ? w.b : w.a];
  const n = M.doc.nodes[nodeId];
  return { wall: w, dir: norm(sub(n, other)) };
}

const newWallThick = () => (ui.tool === 'closetwall' || ui.tool === 'closet') ? 0 : M.stdThick(prefs.wallType);

const CLOSE_CM = 10; // cierre automático: a 10 cm o menos se une a la esquina existente

/** Cuánto tapa, en la dirección dir, lo que ya hay en el punto de inicio de una pared. */
function startBody(p, dir) {
  if (p.startNode) return bodyAt(p.startNode, dir);
  return p.startWall ? bodyAcross(G.geo[p.startWall], dir) : 0;
}

/**
 * Agrega una pared cuya medida visible es len. Si llega a una esquina o a otra pared
 * (a 10 cm o menos de su cara), se une a ella.
 */
function placeWall(start, a, startExt, dir, len, opts) {
  const back = mul(dir, -1);
  const e = add(start, mul(dir, len + startExt));
  let best = null, bd = CLOSE_CM + 1e-6, endExt = 0;
  for (const n of Object.values(M.doc.nodes)) {
    if (n.id === a || M.wallsAt(a).some((w) => w.a === n.id || w.b === n.id)) continue;
    const ext = bodyAt(n.id, back);
    const d = dist(n, add(e, mul(dir, ext)));
    if (d <= bd) { bd = d; best = n.id; endExt = ext; }
  }
  if (!best) {
    const hit = wallBodyAt(e, CLOSE_CM, a, start);
    if (hit) { endExt = bodyAcross(G.geo[hit.wall.id], back); 
      // Punto exacto de la pared al que apunta (la medida se escribe hasta su cara)
      const wall = hit.wall, r = projSeg(add(e, mul(dir, endExt)), M.doc.nodes[wall.a], M.doc.nodes[wall.b]);
      best = M.splitWall(wall.id, r.t > 0 && r.t < 1 ? r.q : hit.q);
    }
  }
  const b = best || M.addNode(e.x, e.y);
  const id = M.addWall(a, b, Math.round((len + startExt + (best ? endExt : 0)) * 10) / 10, opts);
  // Las marcas del flexómetro donde empieza o termina ya cumplieron su función
  for (const m of Object.values(M.doc.marks)) {
    if ([a, b].some((n) => dist(M.doc.nodes[n], markPoint(m)) < 0.5)) delete M.doc.marks[m.id];
  }
  // Si prolonga una pared existente, sigue alineada con ella
  const w = M.doc.walls[id];
  for (const o of M.wallsAt(a)) {
    if (o === w || !o.off) continue;
    const A = M.doc.nodes[o.a], B = M.doc.nodes[o.b], c = norm(sub(B, A));
    const cos = c.x * dir.x + c.y * dir.y;
    if (Math.abs(cos) > 0.9999) { w.off = cos > 0 ? o.off : -o.off; if (o.base) w.base = cos > 0 ? o.base : -o.base; }
  }
  // Al borde de una escalera, el grosor va hacia afuera de ella
  if (w.off == null) { const s = freeSide(M.doc.nodes[a], M.doc.nodes[b]); if (s) w.off = s; }
}

/** ¿Ya hay una pared que sale de esa esquina en la misma dirección? */
function overlaps(nodeId, dir) {
  const n = M.doc.nodes[nodeId];
  return !!nodeId && M.wallsAt(nodeId).some((w) => {
    const d = norm(sub(M.doc.nodes[w.a === nodeId ? w.b : w.a], n));
    return d.x * dir.x + d.y * dir.y > 0.9998;
  });
}

/** Pared cuyo cuerpo (no sus extremos) pasa a ≤ tol cm del punto. */
function wallBodyAt(p, tol, excludeNode, from) {
  let best = null;
  for (const w of M.wallList()) {
    if (excludeNode && (w.a === excludeNode || w.b === excludeNode)) continue;
    const A = M.doc.nodes[w.a], B = M.doc.nodes[w.b];
    const L = dist(A, B);
    const r = projSeg(p, A, B);
    let d = r.d;
    if (from) {
      // Llegando desde `from`, la distancia se mide hasta la cara de ese lado
      const g = G.geo[w.id], s0 = local(g, from).perp, s = local(g, p).perp;
      if (s0 * s > 0) d = Math.max(0, d - (s > 0 ? g.o2 : -g.o1));
    }
    if (d <= tol && r.t * L > 2 && (1 - r.t) * L > 2 && (!best || d < best.d)) best = { wall: w, q: r.q, d };
  }
  return best;
}

/** Paredes que cruza un rayo, si alguna queda cerca de donde se soltó el dedo: medida hasta su cara. */
function gapToWall(start, dir, end, ext, skip) {
  let best = null;
  for (const id in G.geo) {
    const g = G.geo[id], den = cross(dir, g.u);
    if (skip.includes(id) || Math.abs(den) < 0.2) continue;
    const v = sub(g.A, start), t = cross(v, g.u) / den, s = cross(v, dir) / den;
    const d = dist(end, add(start, mul(dir, t)));
    if (t < 1 || s < 0 || s > g.len || d > px(60)) continue;
    if (!best || d < best.d) best = { d, gap: Math.round((t - ext - bodyAcross(g, mul(dir, -1))) * 10) / 10 };
  }
  return best && best.gap > 0 ? best.gap : null;
}

const wallOpts = () => ({ type: prefs.wallType, kind: wallKind(), ...(ui.tool === 'extwall' ? { ext: true } : ui.tool === 'closetwall' ? { closet: true } : {}) });
const wallTitle = (normal, half, ext) => (ui.tool === 'closetwall' ? 'Línea de closet' : ui.tool === 'extwall' ? ext : ui.tool === 'half' ? half : normal);
const wallKind = () => (ui.tool === 'half' ? 'half' : 'full');

// ---------------- Herramienta pared ----------------
const wallTool = {
  pending: null, // { start, startNode, firstDone }
  drag: null,    // { downS, cur, moved }

  reset() { this.pending = null; this.drag = null; ui.preview = null; },

  down(sp, wp) {
    if (!this.pending) {
      const n = findAnchor(wp);
      if (n?.mark) this.pending = { start: { x: n.x, y: n.y }, startNode: null, startWall: n.mark.wall, startMark: n.id, firstDone: false };
      else if (n?.stair) this.pending = this.fromStair(n);
      else if (n) this.pending = { start: { x: n.x, y: n.y }, startNode: n.id, firstDone: false };
      else if (!wallBodyAt(wp, px(TOUCH_PX)) && stairEdgeAt(wp, px(TOUCH_PX))) this.pending = this.fromStair(stairEdgeAt(wp, px(TOUCH_PX)));
      else {
        // Empezar sobre una pared: se parte en ese punto (al confirmar).
        const hit = wallBodyAt(wp, px(TOUCH_PX));
        this.pending = hit
          ? { start: hit.q, startNode: null, startWall: hit.wall.id, firstDone: false }
          : { start: wp, startNode: null, firstDone: false };
      }
    }
    this.drag = { downS: sp, cur: wp, moved: false };
    this.showDrag();
  },

  /** Empezar en el borde de una escalera; si ahí mismo hay una pared, sale de esa pared. */
  fromStair(q) {
    const hit = wallBodyAt(q, CLOSE_CM);
    return { start: hit ? hit.q : { x: q.x, y: q.y }, startNode: null, startWall: hit?.wall.id, startMark: q.id, firstDone: false };
  },

  move(sp, wp) {
    if (!this.drag) return;
    if (dist(sp, this.drag.downS) > 12) this.drag.moved = true;
    this.drag.cur = wp;
    this.showDrag();
  },

  showDrag() {
    const p = this.pending;
    const showEnd = this.drag && (this.drag.moved || p.firstDone);
    const to = showEnd ? findAnchor(this.drag.cur) : null;
    const snapTo = to && to.id !== p.startNode && to.id !== p.startMark ? to : null;
    ui.preview = { start: p.start, end: showEnd ? snapTo || this.drag.cur : null, snap: [p.startNode || p.startMark, snapTo?.id] };
    render(ui);
  },

  up(sp, wp) {
    const p = this.pending, d = this.drag;
    if (!p || !d) return;
    this.drag = null;
    const isFreeEnd = p.startNode && M.degree(p.startNode) === 1;

    if (!p.firstDone && !d.moved) {
      if (isFreeEnd) { this.pending = null; openContinue(p.startNode, null); return; }
      p.firstDone = true;
      ui.preview = { start: p.start, end: null };
      toolHint();
      render(ui);
      return;
    }
    const end = d.cur;
    if (dist(end, p.start) < px(15)) {
      p.firstDone = true;
      ui.preview = { start: p.start, end: null };
      toolHint();
      render(ui);
      return;
    }
    this.pending = null;
    if (isFreeEnd) openContinue(p.startNode, end);
    else openNewWall(p, end);
  },

  cancelGesture() {
    if (this.pending && !this.pending.firstDone) this.pending = null;
    this.drag = null;
    ui.preview = this.pending ? { start: this.pending.start, end: null } : null;
    render(ui);
  },
};

function openNewWall(p, end) {
  // Si el punto final cae sobre una esquina existente, la pared apunta exactamente a ella.
  const found = findAnchor(end);
  const target = found && found.id !== p.startNode && found.id !== p.startMark ? found : null;
  let ang;
  if (target) ang = deg(Math.atan2(target.y - p.start.y, target.x - p.start.x));
  else {
    ang = deg(Math.atan2(end.y - p.start.y, end.x - p.start.x));
    if (prefs.snapAngle) ang = Math.round(ang / 15) * 15;
  }
  const dir = { x: Math.cos(rad(ang)), y: Math.sin(rad(ang)) };
  const t = newWallThick();
  const along = p.startWall && Math.abs(cross(G.geo[p.startWall].u, dir)) < 0.02; // sobre la misma pared
  if (along || overlaps(p.startNode, dir)) {
    ui.preview = null; toolHint(); redraw();
    return toast('Ya hay una pared ahí');
  }
  const ext = startBody(p, dir); // la medida empieza donde termina la pared existente
  const from = add(p.start, mul(dir, ext));
  // De esquina a esquina: se propone la medida que falta
  const gap = target ? Math.round((dist(p.start, target) - ext - anchorBody(target, mul(dir, -1))) * 10) / 10
    : gapToWall(p.start, dir, end, ext, [p.startWall, ...(p.startNode ? M.wallsAt(p.startNode).map((w) => w.id) : [])]);
  const showPreview = (v) => {
    if (v.len > 0) ui.preview = { start: from, end: add(from, mul(dir, v.len)), thick: t, label: fmtLen(v.len) };
    else ui.preview = { start: p.start, end: add(p.start, mul(dir, Math.max(dist(p.start, end), 1))) };
    render(ui);
  };

  const opts = wallOpts();
  setHint('Escribe el largo de la pared');
  openMeasureDialog({
    title: wallTitle('Nueva pared', 'Pared a media altura', 'Pared exterior'),
    note: gap > 0 ? 'Medida entre los dos puntos. Cámbiala si mediste otra cosa.' : '',
    fields: [{ key: 'len', label: 'Largo', unit: 'cm', value: gap > 0 ? gap : null, min: 1, max: 100000 }],
    onChange: showPreview,
    onOk: (v) => {
      M.checkpoint();
      let a = p.startNode;
      if (!a) a = p.startWall && M.doc.walls[p.startWall] ? M.splitWall(p.startWall, p.start) : M.addNode(p.start.x, p.start.y);
      placeWall(p.start, a, ext, dir, v.len, opts);
      ui.preview = null;
      toolHint();
      changed();
    },
    onCancel: () => { ui.preview = null; toolHint(); redraw(); },
  });
}

function openContinue(nodeId, dragEnd) {
  const info = endInfo(nodeId);
  if (!info) return;
  const n = M.doc.nodes[nodeId];
  const start = { x: n.x, y: n.y };
  let side = 'right';
  if (dragEnd) side = cross(info.dir, sub(dragEnd, start)) < 0 ? 'left' : 'right';
  const t = newWallThick();
  // Si se llevó hasta otra esquina, se proponen el largo y el ángulo que faltan
  const hit = dragEnd && findAnchor(dragEnd);
  const target = hit && hit.id !== nodeId ? hit : null;
  let exact = null, gap = null, angle = 90;
  if (target) {
    exact = norm(sub(target, start));
    const turn = deg(Math.atan2(cross(info.dir, exact), info.dir.x * exact.x + info.dir.y * exact.y));
    side = turn < 0 ? 'left' : 'right';
    angle = Math.round((180 - Math.abs(turn)) * 10) / 10;
    gap = Math.round((dist(start, target) - anchorBody(target, mul(exact, -1))) * 10) / 10;
    if (overlaps(nodeId, exact) || angle < 1) { exact = null; gap = null; angle = 90; }
  } else if (dragEnd) gap = gapToWall(start, rotate(info.dir, side === 'left' ? -90 : 90), dragEnd, 0, [info.wall.id]);

  const dirFor = (v) => {
    if (exact && !v.touched.has('angle') && !v.touched.has('side')) return exact;    const turn = 180 - v.angle; // ángulo entre paredes: 180 = sigue recto
    return rotate(info.dir, v.side === 'left' ? -turn : turn);
  };
  const showPreview = (v) => {
    if (!(v.angle > 0 && v.angle < 360)) { ui.preview = { start, end: null }; render(ui); return; }
    const dir = dirFor(v);
    if (v.len > 0) ui.preview = { start, end: add(start, mul(dir, v.len)), thick: t, label: fmtLen(v.len) };
    else ui.preview = { start, end: add(start, mul(dir, px(120))) };
    render(ui);
  };

  const opts = wallOpts();
  setHint('Escribe el largo y el ángulo');
  openMeasureDialog({
    title: wallTitle('Seguir pared', 'Seguir (media altura)', 'Seguir exterior'),
    note: gap > 0 ? 'Medidas hasta el punto elegido. Cámbialas si mediste otra cosa.' : '90° = esquina recta · 180° = sigue derecho',
    fields: [
      { key: 'len', label: 'Largo', unit: 'cm', value: gap > 0 ? gap : null, min: 1, max: 100000 },
      { key: 'angle', label: 'Ángulo', unit: '°', value: angle, min: 1, max: 359, chips: [45, 90, 135, 180] },
    ],
    segments: [{
      key: 'side', value: side, choices: [
        { value: 'left', label: ' Izquierda', icon: ICONS.turnLeft },
        { value: 'right', label: ' Derecha', icon: ICONS.turnRight },
      ],
    }],
    onChange: showPreview,
    onOk: (v) => {
      M.checkpoint();
      placeWall(start, nodeId, 0, dirFor(v), v.len, opts);
      ui.preview = null;
      toolHint();
      changed();
    },
    onCancel: () => { ui.preview = null; toolHint(); redraw(); },
  });
}

// ---------------- Habitación rectangular y escalera ----------------
const floorChoice = (value) => ({
  key: 'floor', label: '¿Descontar del área de piso?', value, choices: [{ value: 'yes', label: 'Sí' }, { value: 'no', label: 'No' }],
});

function startRect(tool) {
  const stairs = tool === 'stairs', outer = tool === 'ext', closet = tool === 'closet';
  wallTool.reset();
  copyTool.reset();
  ui.tool = tool;
  ui.eraseTarget = null;
  updateButtons();
  const H = svg.clientHeight;
  const left = toolbarWidth();
  // Centro del área visible que no tapa el panel de medidas
  const W = svg.clientWidth - (svg.clientWidth > 700 ? 300 : 0);
  const c = toWorld({ x: left + (W - left) / 2, y: H / 2 });
  const t = stairs || outer ? 0 : newWallThick();
  // Una escalera nueva no se pone encima de otra
  if (stairs) for (let s; (s = stairAt(c));) c.x = s.x + s.w + 80;

  const rectFor = (v) => {
    const L = v.len > 0 ? v.len : 100, A = v.wid > 0 ? v.wid : 100;
    return { x: c.x - L / 2, y: c.y - A / 2, w: L, h: A, t };
  };
  const finish = () => { ui.preview = null; ui.tool = null; toolHint(); redraw(); };

  setHint(stairs ? 'Escribe el largo y el ancho de la escalera' : outer ? 'Escribe el largo y el ancho de la casa, medidos por fuera' : 'Escribe el largo y el ancho interiores');
  openMeasureDialog({
    title: stairs ? 'Escalera' : outer ? 'Paredes exteriores' : closet ? 'Closet' : 'Habitación',
    note: stairs ? 'Acércala a otra escalera para unirlas (en L o en U)' : outer ? 'Medidas por fuera. Calcula la fachada y el techo.' : closet ? 'Línea delgada: no suma m² de pared ni guardapolvo' : 'Medidas interiores',
    fields: [
      { key: 'len', label: 'Largo (horizontal)', unit: 'cm', value: 100, min: 1, max: 100000 },
      { key: 'wid', label: 'Ancho (vertical)', unit: 'cm', value: 100, min: 1, max: 100000 },
    ],
    segments: stairs ? [floorChoice(null)] : outer || closet ? [{
      key: 'mode', value: 'rect', choices: [{ value: 'rect', label: closet ? 'Habitación' : 'Rectángulo' }, { value: 'walls', label: closet ? 'Pared' : 'Pared a pared' }],
    }] : [],
    valid: (v) => !stairs || v.floor !== null,
    onChange: (v) => {
      if (v.mode === 'walls') return setTimeout(() => { closeDialog(false); setTool(closet ? 'closetwall' : 'extwall'); });
      ui.preview = { rect: rectFor(v) };
      render(ui);
    },
    onOk: (v) => {
      const r = rectFor(v);
      M.checkpoint();
      if (stairs) { addStair(r.x, r.y, r.w, r.h, v.floor === 'yes'); finish(); return changed(); }
      const tl = M.addNode(r.x, r.y);
      const tr = M.addNode(r.x + r.w, r.y);
      const br = M.addNode(r.x + r.w, r.y + r.h);
      const bl = M.addNode(r.x, r.y + r.h);
      const opts = { type: prefs.wallType, ...(outer ? { ext: true } : closet ? { closet: true } : {}) };
      M.addWall(tl, tr, r.w, opts);
      M.addWall(tr, br, r.h, opts);
      M.addWall(br, bl, r.w, opts);
      M.addWall(bl, tl, r.h, opts);
      ui.preview = null; ui.tool = null; toolHint();
      changed();
    },
    onCancel: finish,
  });
}

// ---------------- Panel de pared (dedo apretado) ----------------
function openWallPanel(w, wp) {
  const opts = choices(w, wp);
  const state = takeState();
  const selOf = (v) => opts[v.part];
  // Espacio del lado que se tocó (o del otro, si por ahí no hay): su cara es la que lleva guardapolvo
  const faces = [w.a, w.b].map((n) => G.faces[G.faceOf.get(hkey(w.id, n))]);
  if (local(G.geo[w.id], wp).perp < (G.geo[w.id].o1 + G.geo[w.id].o2) / 2) faces.reverse();
  const space = w.ext || w.closet || faces[0] === faces[1] ? null : faces.find((f) => f.inner && !isExterior(f)) || null;
  const sideIn = (h) => (h.from === M.doc.walls[h.w.id].a ? 'a' : 'b');
  const mine = space?.hs.find((h) => h.w === w), bare0 = mine && w.noSkirt?.[sideIn(mine)];
  const skirt0 = !bare0 ? 'yes' : bare0 === true ? 'no' : 'some';
  let skirtSeen = skirt0;
  const cm = (n) => String(n).replace('.', ',');
  let part = opts.touched;   // 'tramo' | 'full' (pared completa, si está cortada por otras)
  let problem = '';          // por qué no se puede aplicar el largo escrito
  let can = [true, true];    // qué puntas se pueden mover

  let shift = false;         // si se puede elegir cómo se ajusta la pared vecina

  const resized = (v) => v.touched.has('len') && v.len > 0 && v.len !== selOf(v).len;
  const isFixed = (sel) => sel.walls.some((id) => M.doc.walls[id]?.fixed);
  /** Punta que queda fija (0 o 1): la única posible, o la que se eligió. null = falta elegir. */
  const fixedEnd = (v) => (can[0] !== can[1] ? (can[0] ? 1 : 0) : v.keep == null ? null : Number(v.keep));

  // Si una punta está suelta, lo normal es que sea esa la que se mueve
  const loose = opts.tramo.ends.map((n) => M.degree(n) === 1);
  const keep0 = !opts.full && loose[0] !== loose[1] ? (loose[0] ? '1' : '0') : null;
  const P = opts.tramo.ends.map((n) => M.doc.nodes[n]);
  // Las dos opciones se ordenan igual (la pared completa puede ir en sentido contrario)
  if (opts.full) {
    const [f0, f1] = opts.full.ends.map((n) => M.doc.nodes[n]), d = sub(f1, f0), e = sub(P[1], P[0]);
    if (d.x * e.x + d.y * e.y < 0) { opts.full.ends.reverse(); opts.full.walls.reverse(); }
  }
  const back = sub(P[0], P[1]);
  const corners = [{ value: '0', label: dirName(back) }, { value: '1', label: dirName(mul(back, -1)) }];
  if (['Derecha', 'Abajo'].includes(corners[0].label)) corners.reverse();

  ui.selected = opts[part].walls;
  render(ui);
  const typeName = (t) => (t === 'albanileria' ? 'albañilería' : 'tabique');
  openMeasureDialog({
    title: w.closet ? 'Línea de closet' : w.ext ? 'Pared exterior' : w.kind === 'half' ? 'Pared a media altura' : 'Pared',
    fields: [
      { key: 'len', label: 'Largo', unit: 'cm', value: opts[part].len, min: 1, max: 100000 },
      { key: 'height', label: 'Alto', unit: 'cm', value: M.wallHeight(w), min: 1, max: 10000, show: () => !w.closet },
      { key: 'thick', label: 'Grosor', unit: 'cm', value: M.wallThick(w), min: 1, max: 200, show: () => !w.closet },
      {
        key: 'skirtLen', label: 'Guardapolvo', unit: 'cm', value: typeof bare0 === 'number' ? bare0 : null, min: 1, max: Math.max(opts.tramo.len, opts.full?.len || 0),
        show: (v) => !!space && !resized(v) && v.skirt === 'some',
      },
    ],
    segments: [
      { key: 'keep', label: '¿Qué esquina queda fija?', value: keep0, choices: corners, show: (v) => resized(v) && !isFixed(selOf(v)) && can[0] && can[1] },
      {
        key: 'near', label: 'La pared vecina', value: 'bend', show: (v) => resized(v) && shift, choices: [
          { value: 'bend', label: 'Se inclina' },
          { value: 'whole', label: 'Se mueve entera' },
        ],
      },
      {
        key: 'part', label: 'Qué cambiar', value: part, show: () => !!opts.full, choices: [
          { value: 'tramo', label: `Tramo ${cm(opts.tramo.len)}` },
          { value: 'full', label: `Entera ${cm(opts.full?.len)}` },
        ],
      },
      {
        key: 'type', value: w.type, show: (v) => !resized(v) && !w.closet, choices: [
          { value: 'tabique', label: 'Tabique' },
          { value: 'albanileria', label: 'Albañilería' },
        ],
      },
      {
        key: 'kind', value: w.kind, show: (v) => !resized(v) && !w.closet, choices: [
          { value: 'full', label: 'Completa' },
          { value: 'half', label: 'Media altura' },
        ],
      },
      {
        key: 'skirt', label: 'Guardapolvo', value: skirt0, show: (v) => !!space && !resized(v), choices: [
          { value: 'yes', label: 'Lleva' },
          { value: 'some', label: 'Un tramo' },
          { value: 'no', label: 'No lleva' },
        ],
      },
      {
        key: 'skirtAll', label: 'Aplicar el guardapolvo a', value: 'one', show: (v) => !!space && !resized(v) && v.touched.has('skirt') && v.skirt !== 'some', choices: [
          { value: 'one', label: 'Esta pared' },
          { value: 'all', label: 'Todo el espacio' },
        ],
      },
    ],
    info: (v) => {
      if (problem) return `<span class="warn">${problem}</span>`;
      if (w.closet) return 'No suma m² de pared ni guardapolvo';
      // Pared suelta: cuentan sus dos caras
      const both = looseArea(w) === null ? 1 : 2;
      if (both === 2) {
        const list = selOf(v).walls.map((id) => M.doc.walls[id]);
        const sum = list.reduce((s, x) => s + (looseArea(x, v.height > 0 ? v.height : undefined) || 0), 0);
        return `Superficie (dos caras, sin lo que tapa una escalera): <b>${fmtArea(sum)}</b>`;
      }
      const holes = selOf(v).walls.flatMap(M.attachedTo).filter((o) => o.kind).reduce((s, o) => s + M.openW(o) * Math.min(M.openH(o), v.height), 0);
      const a = (v.len > 0 && v.height > 0) ? fmtArea(Math.max(0, v.len * v.height - holes)) : '—';
      return `Superficie (una cara): <b>${a}</b>`;
    },
    valid: (v) => !problem && !(resized(v) && fixedEnd(v) === null),
    onChange: (v, api) => {
      // Si cambia el tipo y no se escribió un grosor a mano, se usa el estándar del tipo nuevo.
      if (v.touched.has('type') && !v.touched.has('thick') && w.thick == null) api.setField('thick', M.stdThick(v.type));
      if (v.touched.has('kind') && !v.touched.has('height') && w.height == null) {
        api.setField('height', v.kind === 'half' ? settings.halfHeight : settings.wallHeight);
      }
      if (v.skirt !== skirtSeen) { skirtSeen = v.skirt; api.focus(v.skirt === 'some' ? 'skirtLen' : 'len'); }
      putState(state);
      rebuild();
      if (v.part !== part) { part = v.part; v.len = opts[part].len; api.setField('len', v.len); }
      const sel = selOf(v);
      ui.selected = sel.walls;
      ui.anchor = null;
      problem = '';
      shift = false;
      if (resized(v)) {
        can = movable(sel);
        if (isFixed(sel)) problem = 'Pared fijada: suéltala con el Candado para cambiar su largo';
        else if (!can[0] && !can[1]) problem = 'Sus dos esquinas están fijas: suelta una con el Candado para cambiar el largo';
        else if (fixedEnd(v) !== null) {
          ui.anchor = sel.ends[fixedEnd(v)];
          shift = canChooseShift(sel, fixedEnd(v));
          problem = applyLength(sel, fixedEnd(v), v.len, shift && v.near === 'whole') || '';
          if (problem) putState(state);
        }
      }
      render(ui); // se ve cómo queda antes de aceptar
    },
    onClose: () => { putState(state); rebuild(); ui.selected = null; ui.anchor = null; },
    onOk: (v) => {
      const sel = selOf(v);
      if (!sel.walls.every((id) => M.doc.walls[id])) return redraw();
      M.checkpoint();
      if (resized(v)) applyLength(sel, fixedEnd(v), v.len, shift && v.near === 'whole');
      for (const id of sel.walls) {
        const cur = M.doc.walls[id];
        if (v.touched.has('type')) cur.type = v.type;
        if (v.touched.has('kind')) cur.kind = v.kind;
        if (v.touched.has('thick')) cur.thick = v.thick;
        if (v.touched.has('height')) cur.height = v.height;
      }
      if (space && !resized(v) && v.skirt === 'some' && (v.touched.has('skirt') || v.touched.has('skirtLen'))) {
        let rest = v.skirtLen;
        for (const h of space.hs.filter((x) => sel.walls.includes(x.w.id))) {
          const cur = M.doc.walls[h.w.id], part = Math.min(rest, cur.len);
          M.setSkirt(cur, sideIn(h), part);
          rest -= part;
        }
      } else if (space && v.touched.has('skirt')) {
        for (const h of space.hs) {
          const cur = M.doc.walls[h.w.id];
          if (cur && (v.skirtAll === 'all' || sel.walls.includes(cur.id))) M.setSkirt(cur, sideIn(h), v.skirt === 'yes');
        }
      }
      toolHint();
      changed();
    },
    onCancel: () => { toolHint(); M.saveLocal(); redraw(); },
  });
  setHint(w.closet ? '' : `Pared de ${typeName(w.type)}`);
}
// ---------------- Medidas estándar ----------------
function openStandards() {
  const F = (key, label, group) => ({ key, label, unit: 'cm', value: settings[key], min: 1, max: 10000, group });
  openMeasureDialog({
    title: 'Medidas estándar',
    note: 'Se aplican a los elementos nuevos y a los que aún tienen el valor estándar. Los que cambiaste a mano conservan su medida.',
    wide: true,
    okLabel: 'Guardar',
    fields: [
      F('wallHeight', 'Altura de pared', 'Paredes'),
      F('halfHeight', 'Altura media altura', 'Paredes'),
      F('tabique', 'Grosor tabique', 'Paredes'),
      F('albanileria', 'Grosor albañilería', 'Paredes'),
      F('doorW', 'Ancho', 'Puerta'),
      F('doorH', 'Alto', 'Puerta'),
      F('winW', 'Ancho', 'Ventana'),
      F('winH', 'Alto', 'Ventana'),
      F('vanoW', 'Ancho', 'Vano'),
      F('vanoH', 'Alto', 'Vano'),
      F('cdoorW', 'Largo', 'Puerta de closet'),
      F('cdoorH', 'Alto', 'Puerta de closet'),
    ],
    onOk: (v) => {
      for (const k of Object.keys(settings)) if (Number.isFinite(v[k])) settings[k] = v[k];
      saveSettings();
      toast('Medidas estándar guardadas');
      redraw();
    },
  });
}

// ---------------- Textos libres ----------------
/** Texto bajo el punto (caja aproximada del texto). */
function findText(wp) {
  const fs = labelSize() * 1.1;
  const tol = px(10);
  let best = null, bd = Infinity;
  for (const t of Object.values(M.doc.texts)) {
    const hw = (t.text.length * fs * 0.32) + tol, hh = fs * 0.6 + tol;
    const dx = Math.abs(wp.x - t.x), dy = Math.abs(wp.y - t.y);
    if (dx <= hw && dy <= hh && dx + dy < bd) { bd = dx + dy; best = t; }
  }
  return best;
}

function editText(t) {
  openTextDialog({
    title: 'Texto',
    value: t.text,
    onOk: (text) => {
      if (!M.doc.texts[t.id] || text === t.text) return;
      M.checkpoint();
      if (text) M.doc.texts[t.id].text = text;
      else delete M.doc.texts[t.id];
      changed({ prompt: false });
    },
    onDelete: () => { M.checkpoint(); delete M.doc.texts[t.id]; changed({ prompt: false }); },
  });
}

const textTool = {
  drag: null, // texto que se está arrastrando
  down(sp, wp) { this.drag = startTextDrag(sp, wp); },
  move(sp) { if (this.drag) moveDrag(this.drag, sp); },
  up(sp, wp) {
    const d = this.drag;
    this.drag = null;
    if (d?.moved) return endDrag(d);
    const t = d ? M.doc.texts[d.texts[0]] : null;
    if (t) return editText(t);
    openTextDialog({
      title: 'Texto',
      note: 'Solo es una etiqueta: no cambia ningún cálculo.',
      onOk: (text) => {
        if (!text) return;
        M.checkpoint();
        M.addText(wp.x, wp.y, text);
        changed({ prompt: false });
      },
    });
  },
  cancelGesture() { if (this.drag) endDrag(this.drag); this.drag = null; },
};

// ---------------- Herramienta goma ----------------
const eraseTool = {
  target(wp) { return (findText(wp) || markAt(wp, px(22)) || openingAt(wp, px(12)) || findWall(wp) || ghostAt(wp, px(20)) || stairAt(wp))?.id || null; },
  id: null,
  /** Apunta a un elemento. Si es una pared cruzada por otras, solo a su tramo entre cruces. */
  aim(wp) {
    this.id = this.target(wp);
    const w = M.doc.walls[this.id];
    ui.erasePiece = w ? pieceAt(w, wp) : null;
    ui.eraseTarget = ui.erasePiece ? null : this.id;
    render(ui);
  },
  down(sp, wp) { this.aim(wp); },
  move(sp, wp) { this.aim(wp); },
  up() {
    const id = this.id, piece = ui.erasePiece;
    this.id = ui.eraseTarget = ui.erasePiece = null;
    if (!id) return render(ui);
    const wall = M.doc.walls[id] || M.doc.walls[M.doc.openings[id]?.wall];
    if (wall?.fixed) { toast('Pared fijada: suéltala con el Candado para borrar'); return render(ui); }
    if (M.doc.stairs[id]?.fixed) { toast('Escalera fijada: suéltala con el Candado para borrar'); return render(ui); }
    M.checkpoint();
    if (piece) {
      const mid = { x: (piece.A.x + piece.B.x) / 2, y: (piece.A.y + piece.B.y) / 2 };
      uniteCrossings(wall);
      rebuild();
      syncRooms();
      const at = (w) => projSeg(mid, M.doc.nodes[w.a], M.doc.nodes[w.b]).d;
      eraseWall(M.wallList().sort((p, q) => at(p) - at(q))[0].id);
      toolHint();
      return changed({ prompt: false }); // los recortes que quedan no preguntan nombre
    }
    if (M.doc.walls[id]) eraseWall(id);
    else if (M.doc.ghosts[id]) { if (!restoreGhost(id)) toast('Ese tramo ya no calza en el croquis'); }
    else if (M.doc.stairs[id]) deleteStair(M.doc.stairs[id]);
    else for (const k of ['texts', 'openings', 'marks']) delete M.doc[k][id];
    toolHint();
    changed();
  },
  cancelGesture() { this.id = ui.eraseTarget = ui.erasePiece = null; render(ui); },
};

// ---------------- Copiar y pegar (antes y después) ----------------
const copyTool = {
  sel: null, // lo copiado, esperando que se toque dónde pegarlo
  reset() { this.sel = null; ui.copyRect = null; ui.paste = null; },
  down(sp, wp) {
    if (this.sel) return this.aim(wp);
    this.downS = sp; this.w0 = wp; this.moved = false;
  },
  move(sp, wp) {
    if (this.sel) return this.aim(wp);
    if (!this.moved && dist(sp, this.downS) < 12) return;
    this.moved = true;
    const a = this.w0;
    ui.copyRect = { x0: Math.min(a.x, wp.x), x1: Math.max(a.x, wp.x), y0: Math.min(a.y, wp.y), y1: Math.max(a.y, wp.y) };
    render(ui);
  },
  aim(wp) {
    const d = shiftTo(this.sel, wp);
    ui.paste = { sel: this.sel, d, bad: covers(this.sel, d) };
    render(ui);
  },
  up(sp, wp) {
    if (this.sel) {
      this.aim(wp);
      if (ui.paste.bad) return toast('Ahí queda encima de otra cosa. Toca un lugar libre.');
      M.checkpoint();
      paste(this.sel, ui.paste.d);
      this.reset();
      ui.tool = null;
      toolHint();
      changed({ prompt: false });
      fitAll();
      return toast('Copia pegada');
    }
    const sel = pickArea(ui.copyRect);
    ui.copyRect = null;
    if (!sel) { render(ui); return toast(this.moved ? 'No quedó nada completo dentro del recuadro' : 'Todavía no hay nada dibujado'); }
    // Se muestra la copia a la derecha de todo, con espacio libre a la vista
    this.sel = sel;
    const d = { x: Math.max(...allPoints().map((p) => p.x), sel.box.x1) + 100 - sel.box.x0, y: 0 };
    ui.paste = { sel, d, bad: false };
    fitTo([...allPoints(), { x: sel.box.x1 + d.x, y: sel.box.y1 }], toolbarWidth());
    applyView();
    toolHint();
    redraw();
  },
  cancelGesture() { ui.copyRect = null; render(ui); },
};

// ---------------- Mover habitaciones y textos ----------------
function startTextDrag(sp, wp) {
  const t = findText(wp);
  if (!t) return null;
  return { type: 'move', roomId: null, downS: sp, w0: wp, ids: [], texts: [t.id], orig: { [t.id]: { x: t.x, y: t.y } }, moved: false };
}

function startRoomDrag(sp, wp) {
  const rf = roomAt(wp);
  if (!rf) return null;
  if (isBuiltIn(rf.face)) return startGroupDrag(sp, wp, connected(rf.face.hs[0].from));
  if (isRoomFixed(rf.face)) return { type: 'pan', last: sp, downS: sp, fixedRoom: true };
  return { type: 'move', roomId: rf.room.id, downS: sp, w0: wp, ids: [], texts: [], orig: {}, moved: false };
}

/** Habitación con otra metida adentro (o la de adentro): comparten paredes y se mueven juntas. */
const isBuiltIn = (face) => {
  const twin = (f) => f.inner && f.hs.some((h) => h.w.twin);
  // Separados por una línea de closet: son parte de la misma habitación
  if (face.hs.some((h) => h.w.closet && G.faces[G.faceOf.get(hkey(h.w.id, h.to))].inner)) return true;
  return twin(face) || face.hs.some((h) => twin(G.faces[G.faceOf.get(hkey(h.w.id, h.to))]));
};

/** Todas las esquinas unidas por paredes a la esquina n. */
function connected(n) {
  const set = new Set([n]);
  for (const x of set) for (const h of G.star[x] || []) set.add(h.to);
  return set;
}
const boxIn = (nodes) => {
  const P = [...nodes].map((n) => M.doc.nodes[n]), xs = P.map((p) => p.x), ys = P.map((p) => p.y);
  return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
};
const inBox = (p, b) => p.x >= b.x0 && p.x <= b.x1 && p.y >= b.y0 && p.y <= b.y1;

/** Paredes que no cierran un espacio: se toman de una pared, o tocando entre ellas. */
function openGroupAt(wp) {
  const borders = (w) => [w.a, w.b].some((n) => G.faces[G.faceOf.get(hkey(w.id, n))].inner);
  const w = findWall(wp);
  if (w) return borders(w) ? null : connected(w.a);
  const rf = roomAt(wp), size = (b) => (b.x1 - b.x0) * (b.y1 - b.y0); // gana lo más chico: el grupo o la habitación
  const done = new Set();
  for (const x of M.wallList()) {
    if (done.has(x.a)) continue;
    const set = connected(x.a);
    set.forEach((n) => done.add(n));
    const walls = M.wallList().filter((q) => set.has(q.a));
    if (walls.length > 1 && !walls.some(borders) && inBox(wp, boxIn(set)) && (!rf || size(boxIn(set)) < rf.face.area)) return set;
  }
  return null;
}
const isGroupFixed = (nodes) => [...nodes].some((n) => M.doc.nodes[n].fixed) || M.wallList().some((w) => w.fixed && nodes.has(w.a));

function startGroupDrag(sp, wp, nodes) {
  if (!nodes) return null;
  if (isGroupFixed(nodes)) return { type: 'pan', last: sp, downS: sp, fixedRoom: true };
  return { type: 'move', group: nodes, downS: sp, w0: wp, ids: [], texts: [], orig: {}, moved: false };
}

/** Anota lo que va con un grupo de paredes: lo que está dentro de sus espacios o entre ellas. */
function prepareGroup(g) {
  const b = boxIn(g.group);
  const inside = (p) => { const r = roomAt(p); return r ? r.face.hs.every((h) => g.group.has(h.from)) : inBox(p, b); };
  g.ids = [...g.group];
  g.texts = Object.values(M.doc.texts).filter(inside).map((t) => t.id);
  g.stairs = [...new Set(stairList().filter((s) => inside(stairCenter(s))).flatMap(groupOf))].map((s) => s.id);
  g.points = Object.values(M.doc.ghosts).filter((q) => inside({ x: (q.A.x + q.B.x) / 2, y: (q.A.y + q.B.y) / 2 })).flatMap((q) => [q.A, q.B]);
  g.points0 = g.points.map((p) => ({ ...p }));
  for (const [ids, from] of [[g.ids, M.doc.nodes], [g.texts, M.doc.texts], [g.stairs, M.doc.stairs]]) for (const id of ids) g.orig[id] = { x: from[id].x, y: from[id].y };
}

/** Arrastrar una escalera, junto con las que estén unidas a ella. */
function startStairDrag(sp, wp) {
  const s = stairAt(wp);
  if (!s) return null;
  if (s.fixed) return { type: 'pan', last: sp, downS: sp, fixedRoom: true };
  const list = groupOf(s);
  return { type: 'move', stair: s.id, downS: sp, w0: wp, ids: [], texts: [], stairs: list.map((o) => o.id), orig: Object.fromEntries(list.map((o) => [o.id, { x: o.x, y: o.y }])), moved: false };
}

/** Arrastrar una puerta, ventana o vano: se desliza por su pared. */
function startOpeningDrag(sp, wp) {
  const o = openingAt(wp, px(12));
  if (!o || M.doc.walls[o.wall].fixed) return null;
  return { type: 'move', opening: o.id, s0: span(o)[0], downS: sp, w0: wp, moved: false };
}

/** Al empezar a mover: suelta la habitación de sus vecinas y anota qué va con ella. */
function prepareRoomDrag(g) {
  const faceOfRoom = () => roomFaces().find((rf) => rf.room.id === g.roomId)?.face;
  if (detachRoom(faceOfRoom())) { rebuild(); syncRooms(); }
  let face = faceOfRoom();
  if (!face) return;
  normalize(face);
  rebuild();
  face = faceOfRoom();
  g.ids = movingNodes(face);
  // Cada texto va con el espacio en el que está, si ese espacio se mueve
  const goes = new Set(g.ids);
  g.texts = Object.values(M.doc.texts)
    .filter((t) => roomAt(t)?.face.hs.every((h) => goes.has(h.from)))
    .map((t) => t.id);
  const inside = (p) => roomAt(p)?.face.hs.every((h) => goes.has(h.from));
  g.stairs = [...new Set(stairList().filter((s) => inside(stairCenter(s))).flatMap(groupOf))].map((s) => s.id);
  for (const id of g.stairs) g.orig[id] = { x: M.doc.stairs[id].x, y: M.doc.stairs[id].y };
  // Los tramos borrados se recuerdan en su lugar dentro de la habitación
  g.points = Object.values(M.doc.ghosts).filter((q) => inside({ x: (q.A.x + q.B.x) / 2, y: (q.A.y + q.B.y) / 2 })).flatMap((q) => [q.A, q.B]);
  g.points0 = g.points.map((p) => ({ ...p }));
  g.walls = new Set(M.wallList().filter((w) => goes.has(w.a) && goes.has(w.b)).map((w) => w.id));
  for (const id of g.ids) g.orig[id] = { x: M.doc.nodes[id].x, y: M.doc.nodes[id].y };
  for (const id of g.texts) g.orig[id] = { x: M.doc.texts[id].x, y: M.doc.texts[id].y };
}

function moveDrag(g, sp) {
  if (!g.moved) {
    if (dist(sp, g.downS) < 12) return;
    g.moved = true;
    M.checkpoint();
    if (g.group) prepareGroup(g);
    if (g.roomId) { prepareRoomDrag(g); ui.selectedRoom = g.roomId; }
  }
  const wp = toWorld(sp);
  if (g.opening) {
    const o = M.doc.openings[g.opening], wall = G.geo[o.wall], w = M.openW(o);
    const s = freeSpot(o.wall, w, g.s0 + local(wall, wp).along - local(wall, g.w0).along, o.id);
    if (s !== null) o.at = s + o.anchor * w;
    return render(ui);
  }
  const place = (dx, dy) => {
    for (const id of g.ids) { const n = M.doc.nodes[id]; n.x = g.orig[id].x + dx; n.y = g.orig[id].y + dy; }
    for (const id of g.texts) { const t = M.doc.texts[id]; t.x = g.orig[id].x + dx; t.y = g.orig[id].y + dy; }
    for (const id of g.stairs || []) { const s = M.doc.stairs[id]; s.x = g.orig[id].x + dx; s.y = g.orig[id].y + dy; }
    (g.points || []).forEach((p, i) => { p.x = g.points0[i].x + dx; p.y = g.points0[i].y + dy; });
  };
  const dx = wp.x - g.w0.x, dy = wp.y - g.w0.y;
  place(dx, dy);
  // Imán: las paredes atraen desde más lejos que las esquinas
  let snap = null;
  if (g.stair) snap = snapStairs(g.stairs.map((id) => M.doc.stairs[id]), px(14));
  else if (g.walls) { rebuild(); const face = dragFace(g); snap = face && snapRoom(face, g.walls, px(24), px(10)); }
  if (snap) place(dx + snap.x, dy + snap.y);
  if (g.group) {
    rebuild();
    const s = pullGroup(g.group, px(24), px(16));
    g.mark = s?.mark;
    if (s) place(dx + s.x, dy + s.y);
  }
  if (g.walls) {
    // Una marca del flexómetro atrae la esquina interior de la habitación, a lo largo de su pared
    if (snap) rebuild();
    const s = markPull(g);
    g.mark = s?.id;
    if (s) place(dx + (snap?.x || 0) + s.x, dy + (snap?.y || 0) + s.y);
  }
  render(ui);
}
function markPull(g) {
  const face = dragFace(g);
  let best = null;
  for (const m of face ? Object.values(M.doc.marks) : []) {
    if (g.walls.has(m.wall) || !G.geo[m.wall]) continue;
    const P = markPoint(m), { u, n, t } = G.geo[m.wall];
    for (const c of face.clear) {
      const v = sub(P, c), k = v.x * u.x + v.y * u.y;
      if (Math.abs(k) < px(24) && Math.abs(v.x * n.x + v.y * n.y) < px(24) + t * 2 && (!best || Math.abs(k) < Math.abs(best.k))) best = { id: m.id, k, x: u.x * k, y: u.y * k };
    }
  }
  return best;
}
const dragFace = (g) => roomFaces().find((rf) => rf.room.id === g.roomId)?.face;

function endDrag(g) {
  ui.selectedRoom = null;
  if (!g.moved) return;
  if (g.stair && joinTouching(M.doc.stairs[g.stair])) toast('Escaleras unidas');
  if (g.group) {
    if (g.mark) delete M.doc.marks[g.mark];
    if (attachGroup(g.group)) { toast('Paredes unidas'); return changed(); }
  }
  if (g.walls) {
    if (g.mark) delete M.doc.marks[g.mark]; // la marca ya cumplió su función
    rebuild();
    let face = dragFace(g);
    if (face && fuse(face, g.walls)) { toast('Habitaciones unidas'); syncRooms(); face = dragFace(g); }
    if (face && joinInside(M.doc.rooms[g.roomId], face)) toast('La habitación quedó dentro de la otra');
  }
  changed({ prompt: false });
}

// ---------------- Panel de escalera (dedo apretado) ----------------
function openStairPanel(s) {
  ui.selected = [s.id];
  render(ui);
  setHint('');
  const size = { w: s.w, h: s.h };
  openMeasureDialog({
    title: 'Escalera',
    fields: [
      { key: 'w', label: 'Largo (horizontal)', unit: 'cm', value: Math.round(s.w * 10) / 10, min: 1, max: 100000 },
      { key: 'h', label: 'Ancho (vertical)', unit: 'cm', value: Math.round(s.h * 10) / 10, min: 1, max: 100000 },
    ],
    segments: [floorChoice(s.floor ? 'yes' : 'no'), ...(groupOf(s).length < 2 ? [] : [{
      key: 'join', value: 'yes', choices: [{ value: 'yes', label: 'Unida' }, { value: 'no', label: 'Separar' }],
    }])],
    onClose: () => { ui.selected = null; },
    onOk: (v) => {
      const cur = M.doc.stairs[s.id];
      toolHint();
      if (!cur || !v.touched.size) return redraw();
      if (cur.fixed && ['w', 'h', 'join'].some((k) => v.touched.has(k))) { toast('Escalera fijada: suéltala con el Candado para cambiarla'); return redraw(); }
      M.checkpoint();
      cur.floor = v.floor === 'yes';
      if (v.join === 'no') separate(cur);
      resizeStair(cur, v.touched.has('w') ? v.w : size.w, v.touched.has('h') ? v.h : size.h);
      changed();
    },
    onCancel: () => { toolHint(); redraw(); },
  });
}
// ---------------- Puertas, ventanas y vanos ----------------
const openingTool = {
  downS: null, moved: false, result: null,
  aim(wp) {
    const mark = markAt(wp, px(30));
    const wall = mark ? null : wallAt(wp, px(26));
    this.result = mark || wall ? draftAt(ui.tool, wp, wall, mark) : null;
    ui.draft = this.result?.opening || null;
    render(ui);
  },
  down(sp, wp) { this.downS = sp; this.moved = false; this.aim(wp); },
  move(sp, wp) { if (dist(sp, this.downS) > 12) this.moved = true; if (this.moved) this.aim(wp); },
  up(sp, wp) {
    const r = this.result;
    const there = !this.moved && !r?.mark && openingAt(wp, px(12));
    this.cancelGesture();
    if (there) return openOpeningPanel(there); // tocar uno que ya existe lo edita
    if (!r) return toast('Toca sobre una pared');
    if (r.error) return toast(r.error);
    M.checkpoint();
    M.addOpening(r.opening);
    if (r.mark) delete M.doc.marks[r.mark.id]; // la marca ya cumplió su función
    changed();
  },
  cancelGesture() { this.result = null; ui.draft = null; render(ui); },
};

const dirName = (v) => (Math.abs(v.x) >= Math.abs(v.y) ? (v.x > 0 ? 'Derecha' : 'Izquierda') : (v.y > 0 ? 'Abajo' : 'Arriba'));

/** Nombre de cada lado de una pared, para elegir hacia dónde abre una puerta. */
function sideName(w, side) {
  const face = (s) => G.faces[G.faceOf.get(hkey(w.id, s > 0 ? w.a : w.b))];
  const here = face(side), there = face(-side);
  if (here.inner && here !== there) return roomFaces().find((rf) => rf.face === here)?.room.name || 'Adentro';
  if (there.inner && here !== there) return 'Afuera';
  return dirName(mul(G.geo[w.id].n, side));
}

function openOpeningPanel(o) {
  const w = M.doc.walls[o.wall], u = G.geo[w.id].u;
  const apply = (target, v) => {
    if (v.touched.has('w')) target.w = v.w;
    if (v.touched.has('h')) target.h = v.h;
    if (o.kind === 'door') { target.hinge = v.hinge; target.side = Number(v.side); }
    return target;
  };
  const hinges = [{ value: 'a', label: dirName(mul(u, -1)) }, { value: 'b', label: dirName(u) }];
  if (['Derecha', 'Abajo'].includes(hinges[0].label)) hinges.reverse();
  const done = () => { ui.editing = null; toolHint(); };
  setHint('');
  openMeasureDialog({
    title: NAMES[o.kind],
    fields: [
      { key: 'w', label: o.kind === 'cdoor' ? 'Largo' : 'Ancho', unit: 'cm', value: M.openW(o), min: 1, max: maxWidth(o) },
      { key: 'h', label: 'Alto', unit: 'cm', value: M.openH(o), min: 1, max: Math.max(M.wallHeight(w), M.openH(o)), show: () => !w.closet },
    ],
    segments: o.kind !== 'door' ? [] : [
      { key: 'hinge', label: 'Bisagra', value: o.hinge, choices: hinges },
      { key: 'side', label: 'Abre hacia', value: String(o.side), choices: [1, -1].map((s) => ({ value: String(s), label: sideName(w, s).replace(/</g, '&lt;') })) },
    ],
    onChange: (v) => {
      const e = apply({ ...o }, v);
      if (!(e.w == null || e.w > 0)) e.w = o.w;
      ui.editing = e;
      render(ui);
    },
    onOk: (v) => {
      done();
      const cur = M.doc.openings[o.id];
      if (!cur || !v.touched.size) return redraw();
      M.checkpoint();
      apply(cur, v);
      // Si al ensancharla topa con otra, se corre lo justo para caber
      const width = M.openW(cur);
      const s = freeSpot(cur.wall, width, cur.at - cur.anchor * width, cur.id);
      if (s !== null) cur.at = s + cur.anchor * width;
      changed({ prompt: false });
    },
    onCancel: () => { done(); redraw(); },
  });
}

// ---------------- Flexómetro (huincha) ----------------
const tapeTool = {
  down() {}, move() {}, cancelGesture() {},
  up(sp, wp) {
    const wall = wallAt(wp, px(26));
    if (!wall) return toast('Toca sobre una pared');
    const face = runFor(wall, wp);
    const near = dist(wp, face.ends[0]) <= dist(wp, face.ends[1]) ? 0 : 1;
    const back = sub(face.ends[0], face.ends[1]);
    const corners = [{ value: '0', label: dirName(back) }, { value: '1', label: dirName(mul(back, -1)) }];
    if (['Derecha', 'Abajo'].includes(corners[0].label)) corners.reverse();
    const done = () => { ui.preview = null; };
    setHint('Escribe la distancia desde la esquina marcada');
    openMeasureDialog({
      title: 'Flexómetro',
      fields: [{ key: 'd', label: 'Distancia', unit: 'cm', min: 1, max: Math.round(face.len * 10) / 10 }],
      segments: [{ key: 'end', label: 'Medir desde la esquina', value: String(near), choices: corners }],
      onChange: (v) => {
        const from = face.ends[Number(v.end)], to = face.ends[1 - Number(v.end)];
        ui.preview = { tape: {
          from, label: fmtLen(v.d),
          to: v.d > 0 && v.d <= face.len + 0.1 ? add(from, mul(norm(sub(to, from)), v.d)) : null,
        } };
        render(ui);
      },
      onOk: (v) => {
        done();
        M.checkpoint();
        M.addMark(markOn(face, Number(v.end), v.d));
        changed();
        setHint('Marca lista: elige Pared, Puerta, Ventana o Vano y toca la marca');
      },
      onCancel: () => { done(); toolHint(); redraw(); },
    });
  },
};

// ---------------- Girar una habitación 90° ----------------
const rotateTool = {
  downS: null,
  down(sp) { this.downS = sp; },
  move() {},
  cancelGesture() {},
  up(sp, wp) {
    if (dist(sp, this.downS) > 12) return;
    const st = stairAt(wp);
    if (st) {
      if (st.fixed) return toast('Escalera fijada: suéltala con el Candado para girarla');
      M.checkpoint();
      const list = groupOf(st), m = (lo, hi) => (Math.min(...list.map(lo)) + Math.max(...list.map(hi))) / 2;
      const c = { x: m((s) => s.x, (s) => s.x + s.w), y: m((s) => s.y, (s) => s.y + s.h) };
      list.forEach((s) => turnStair(s, c));
      return changed({ prompt: false });
    }
    const rf = roomAt(wp);
    const group = openGroupAt(wp) || (rf && isBuiltIn(rf.face) ? connected(rf.face.hs[0].from) : null);
    if (!rf && !group) return toast('Toca dentro de una habitación o una escalera');
    if (group ? isGroupFixed(group) : isRoomFixed(rf.face)) return toast('Habitación fijada: suéltala con el Candado para girarla');
    M.checkpoint();
    const g = { roomId: rf?.room.id, group, ids: [], texts: [], stairs: [], points: [], orig: {} };
    if (group) prepareGroup(g); else prepareRoomDrag(g);
    const P = group ? g.ids.map((id) => M.doc.nodes[id]) : roomFaces().find((x) => x.room.id === g.roomId).face.poly;
    const mid = (k) => (Math.min(...P.map((p) => p[k])) + Math.max(...P.map((p) => p[k]))) / 2;
    const cx = mid('x'), cy = mid('y');
    for (const o of [...g.ids.map((id) => M.doc.nodes[id]), ...g.texts.map((id) => M.doc.texts[id]), ...g.points]) {
      const dx = o.x - cx, dy = o.y - cy;
      o.x = cx - dy;
      o.y = cy + dx;
    }
    for (const id of g.stairs) turnStair(M.doc.stairs[id], { x: cx, y: cy });
    changed({ prompt: false });
  },
};

// ---------------- Candado (fijar esquinas, paredes y escaleras) ----------------
const lockTool = {
  downS: null,
  down(sp) { this.downS = sp; },
  move() {},
  cancelGesture() {},
  up(sp, wp) {
    if (dist(sp, this.downS) > 12) return;
    // Primero las esquinas, después las paredes, las escaleras y la habitación completa
    const n = findNode(wp, 24);
    const s = n || findWall(wp) ? null : stairAt(wp);
    if (n || s) {
      M.checkpoint();
      const fix = !(n || s).fixed;
      for (const x of n ? [n] : groupOf(s)) { if (fix) x.fixed = true; else delete x.fixed; }
      navigator.vibrate?.(20);
      toast((n ? 'Esquina ' : 'Escalera ') + (fix ? 'fijada' : 'suelta'));
      return changed();
    }
    const w = findWall(wp);
    const rf = w ? null : roomAt(wp);
    const walls = w ? [w] : rf ? [...new Set(rf.face.hs.map((h) => h.w))] : [];
    if (!walls.length) return;
    M.checkpoint();
    const fix = !walls.every((x) => x.fixed);
    for (const x of walls) { if (fix) x.fixed = true; else delete x.fixed; }
    navigator.vibrate?.(20);
    toast(w ? (fix ? 'Pared fijada' : 'Pared suelta') : (fix ? 'Habitación fijada' : 'Habitación suelta'));
    changed();
  },
};

// ---------------- Guardar, terminar y lista de clientes ----------------
const today = () => {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()}`;
};

// prefs.client = croquis abierto: { id, name, date }. Sin nombre todavía: null.
let saveTimer = null;
/** Guarda solo, un momento después de cada cambio, si el croquis ya tiene cliente. */
function autosave() {
  clearTimeout(saveTimer);
  if (prefs.client) saveTimer = setTimeout(() => saveNow().catch(() => toast('No se pudo guardar en la tablet')), 600);
}
async function saveNow() {
  clearTimeout(saveTimer);
  saveTimer = null;
  const c = prefs.client;
  if (!c) return;
  if (!c.id) { // nombre puesto con una versión anterior
    if (!hasDrawing()) { prefs.client = null; return savePrefs(); }
    c.id = newSketchId();
    savePrefs();
  }
  await putSketch({ ...c, updated: Date.now(), doc: JSON.parse(JSON.stringify(M.doc)) });
}
const newSketchId = () => 's' + Date.now().toString(36);
const hasDrawing = () => allPoints().length > 0 || Object.keys(M.doc.texts).length > 0;

/** ¿Ya hay otro croquis con ese nombre? */
async function nameTaken(name, id) {
  const key = (s) => s.trim().toLowerCase();
  return (await listSketches()).some((s) => s.id !== id && key(s.name) === key(name));
}

/** Pregunta el nombre del cliente y guarda el croquis abierto. then(name) sigue después. */
function askClient({ title, note, okLabel, value, extra, then }) {
  const go = (next) => async (name) => {
    const again = (msg) => { toast(msg); askClient({ title, note, okLabel, value: name, extra, then }); };
    if (!name) return again('Escribe el nombre del cliente');
    try {
      const old = prefs.client;
      if (await nameTaken(name, old?.id)) return again('Ya hay un croquis con ese nombre. Agrégale algo, por ejemplo «2».');
      // La fecha queda registrada al escribir el nombre por primera vez
      prefs.client = old ? { ...old, name } : { id: newSketchId(), name, date: today() };
      savePrefs();
      await saveNow();
      navigator.storage?.persist?.();
    } catch { return toast('No se pudo guardar. Tu dibujo sigue en la pantalla.'); }
    next(name);
  };
  openTextDialog({ title, note, okLabel, value: value ?? prefs.client?.name ?? '', onOk: go(then), extra: extra && { label: extra.label, onClick: go(extra.then) } });
}

/** Cambia lo que está en pantalla por otro croquis guardado, o por un lienzo en blanco. */
function showSketch(s) {
  clearTimeout(saveTimer);
  nameQueue.length = 0;
  M.openDoc(s?.doc);
  prefs.client = s ? { id: s.id, name: s.name, date: s.date } : null;
  savePrefs();
  Object.assign(ui, { preview: null, selected: null, anchor: null, editing: null, selectedRoom: null });
  rebuild();
  syncRooms();
  fitTo(allPoints(), toolbarWidth());
  applyView();
  setTool(s ? null : 'wall');
}

function downloadPdf() {
  const { name, date } = prefs.client, bytes = buildPdf(name, date);
  if (!bytes) return false;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
  a.download = `${name.replace(/[\\/:*?"<>|]/g, ' ').trim()} ${date}.pdf`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  return true;
}

function openSave() {
  if (!hasDrawing()) return toast('Todavía no hay nada dibujado');
  const pdf = () => { try { return downloadPdf(); } catch (e) { console.error(e); return false; } };
  askClient({
    title: 'Nombre del cliente',
    note: 'Se guarda en Clientes y se crea el PDF en Descargas.',
    okLabel: 'Guardar y terminar',
    then: () => {
      if (!pdf()) return toast('El croquis se guardó, pero no se pudo crear el PDF');
      showSketch(null);
      toast('Guardado. Lienzo nuevo listo.');
    },
    extra: { label: 'Guardar y seguir dibujando', then: () => toast(pdf() ? 'Croquis y PDF guardados' : 'El croquis se guardó, pero no se pudo crear el PDF') },
  });
}

/** Antes de salir del croquis abierto: queda guardado (si no tiene nombre, se pide). */
async function leaveSketch(then) {
  if (prefs.client) {
    try { await saveNow(); } catch { return toast('No se pudo guardar. Tu dibujo sigue en la pantalla.'); }
    return then();
  }
  if (!hasDrawing()) return then();
  askClient({ title: 'Croquis sin guardar', note: 'Escribe el nombre del cliente para no perder lo que está en pantalla.', okLabel: 'Guardar', then });
}

async function openClients() {
  closeDialog(true);
  let list;
  try { await saveNow(); list = await listSketches(); } catch { return toast('No se pudo abrir la lista'); }
  const id0 = prefs.client?.id;
  const failed = () => toast('No se pudo completar');
  openListDialog({
    title: 'Clientes',
    items: list.map((s) => ({ id: s.id, name: s.name, date: s.date, current: s.id === id0 })),
    onNew: () => leaveSketch(() => { showSketch(null); toast('Lienzo nuevo listo'); }),
    onOpen: (id) => leaveSketch(async () => {
      try { const s = await getSketch(id); if (s) showSketch(s); else failed(); } catch { failed(); }
    }),
    onRename: (id) => {
      const s = list.find((x) => x.id === id);
      openTextDialog({
        title: 'Nombre del cliente', value: s.name, okLabel: 'Guardar', onCancel: openClients,
        onOk: async (name) => {
          try {
            if (name && name !== s.name) {
              if (await nameTaken(name, id)) toast('Ya hay un croquis con ese nombre');
              else {
                await putSketch({ ...(await getSketch(id)), name });
                if (id === prefs.client?.id) { prefs.client.name = name; savePrefs(); }
              }
            }
          } catch { failed(); }
          openClients();
        },
      });
    },
    onDelete: async (id) => {
      try {
        if (id === prefs.client?.id) { clearTimeout(saveTimer); await deleteSketch(id); showSketch(null); } else await deleteSketch(id);
        toast('Croquis borrado');
      } catch { failed(); }
      openClients();
    },
  });
}

document.addEventListener('visibilitychange', () => { if (document.hidden && saveTimer) saveNow().catch(() => {}); });
// ---------------- Gestos ----------------
const pointers = new Map();
let gesture = null; // { type: 'tool' | 'pinch' | 'pan' | 'move' | 'none', ... }
let longPress = null;
const LONG_MS = 550;

function activeTool() {
  if (['wall', 'half', 'extwall', 'closetwall'].includes(ui.tool)) return wallTool;
  if (ui.tool === 'erase') return eraseTool;
  if (ui.tool === 'text') return textTool;
  if (ui.tool === 'copy') return copyTool;
  if (NAMES[ui.tool]) return openingTool;
  if (ui.tool === 'tape') return tapeTool;
  if (ui.tool === 'lock') return lockTool;
  if (ui.tool === 'rotate') return rotateTool;
  return null;
}

function cancelLongPress() {
  if (longPress) { clearTimeout(longPress.timer); longPress = null; }
}

function startLongPress(sp) {
  cancelLongPress();
  if (ui.paste) return;
  const wp = toWorld(sp);
  longPress = {
    sp,
    timer: setTimeout(() => {
      longPress = null;
      if (isDialogOpen()) return;
      // Prioridad: texto, puerta/ventana/vano, pared, habitación (tocando su interior)
      const t = findText(wp);
      const o = t ? null : openingAt(wp, px(12));
      const w = t || o ? null : findWall(wp);
      const s = t || o || w ? null : stairAt(wp);
      const rf = t || o || w || s ? null : roomAt(wp);
      if (!t && !o && !w && !s && !rf) return;
      if (gesture?.type === 'tool') activeTool()?.cancelGesture();
      gesture = { type: 'none' };
      navigator.vibrate?.(30);
      if (t) editText(t);
      else if (o) openOpeningPanel(o);
      else if (w) openWallPanel(w, wp);
      else if (s) openStairPanel(s);
      else renameRoom(rf.room.id);
    }, LONG_MS),
  };
}

function startPinch() {
  const [p1, p2] = [...pointers.values()];
  const m = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  gesture = { type: 'pinch', d0: Math.max(dist(p1, p2), 1), w0: toWorld(m), s0: view.s };
}

svg.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
  try { svg.setPointerCapture(e.pointerId); } catch { /* puntero sintético */ }
  const sp = screenPoint(e);
  pointers.set(e.pointerId, sp);

  if (pointers.size === 2) {
    cancelLongPress();
    if (gesture?.type === 'tool') activeTool()?.cancelGesture();
    if (gesture?.type === 'move') endDrag(gesture);
    startPinch();
    return;
  }
  if (pointers.size > 2) return;

  // Un dedo
  if (isDialogOpen() || e.button === 2) { gesture = { type: 'pan', last: sp }; return; }
  startLongPress(sp);
  if (!activeTool()) {
    // Mover: arrastrar un texto, una habitación, o la hoja si se toca fuera de ellos
    gesture = startTextDrag(sp, toWorld(sp)) || startOpeningDrag(sp, toWorld(sp)) || startStairDrag(sp, toWorld(sp)) || startGroupDrag(sp, toWorld(sp), openGroupAt(toWorld(sp))) || startRoomDrag(sp, toWorld(sp)) || { type: 'pan', last: sp };
    return;
  }
  gesture = { type: 'tool' };
  activeTool().down(sp, toWorld(sp));
});

svg.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  const sp = screenPoint(e);
  pointers.set(e.pointerId, sp);
  if (longPress && dist(sp, longPress.sp) > 10) cancelLongPress();
  if (!gesture) return;

  if (gesture.type === 'pinch' && pointers.size >= 2) {
    const [p1, p2] = [...pointers.values()];
    const m = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
    setScaleAround(m, gesture.w0, gesture.s0 * dist(p1, p2) / gesture.d0);
    applyView();
    render(ui);
  } else if (gesture.type === 'pan') {
    if (gesture.fixedRoom && dist(sp, gesture.downS) > 12) { gesture.fixedRoom = false; toast('Está fijada con el Candado: solo se mueve la hoja'); }
    view.tx += sp.x - gesture.last.x;
    view.ty += sp.y - gesture.last.y;
    gesture.last = sp;
    applyView();
  } else if (gesture.type === 'move') {
    moveDrag(gesture, sp);
  } else if (gesture.type === 'tool') {
    activeTool()?.move(sp, toWorld(sp));
  }
});

function endPointer(e, cancelled) {
  if (!pointers.has(e.pointerId)) return;
  const sp = screenPoint(e);
  pointers.delete(e.pointerId);
  cancelLongPress();
  if (!gesture) return;

  if (gesture.type === 'tool') {
    if (cancelled) activeTool()?.cancelGesture();
    else activeTool()?.up(sp, toWorld(sp));
    gesture = null;
  } else if (gesture.type === 'pinch') {
    // Al levantar un dedo del pellizco, el otro no dibuja nada hasta soltarlo.
    gesture = pointers.size ? { type: 'none' } : null;
  } else if (gesture.type === 'move') {
    endDrag(gesture);
    gesture = pointers.size ? { type: 'none' } : null;
  } else if (!pointers.size) {
    if (gesture.type === 'pan') render(ui);
    gesture = null;
  }
}
svg.addEventListener('pointerup', (e) => endPointer(e, false));
svg.addEventListener('pointercancel', (e) => endPointer(e, true));
svg.addEventListener('contextmenu', (e) => e.preventDefault());

// Rueda del ratón (para probar en computador)
svg.addEventListener('wheel', (e) => {
  e.preventDefault();
  zoomAt(screenPoint(e), Math.exp(-e.deltaY * 0.0015));
  applyView();
  render(ui);
}, { passive: false });

// Atajos de teclado (computador)
window.addEventListener('keydown', (e) => {
  if (isDialogOpen()) return;
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); }
  else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); doRedo(); }
  else if (e.key === 'Escape') { wallTool.reset(); toolHint(); redraw(); }
});

document.addEventListener('gesturestart', (e) => e.preventDefault());

// ---------------- Inicio ----------------
setupToolbar();
fitTo(allPoints(), toolbarWidth());
applyView();
toolHint();
changed({ prompt: false });

window.addEventListener('resize', () => render(ui));

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// Acceso para pruebas desde la consola
window.__croquis = { M, view, ui, get G() { return G; } };
