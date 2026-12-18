// Croquis de terreno — etapas 1 a 3.
import * as M from './model.js';
import { view, applyView, toWorld, screenPoint, setScaleAround, zoomAt, fitTo } from './view.js';
import { render, px, labelSize } from './render.js';
import { wallAt, rebuild } from './topology.js';
import { syncRooms, roomAt, roomFaces, setRoomName } from './rooms.js';
import { detachRoom, movingNodes } from './move.js';
import { buildToolbar, setButton, toolbarWidth } from './toolbar.js';
import { openMeasureDialog, openTextDialog, isDialogOpen } from './dialog.js';
import { settings, saveSettings, prefs, savePrefs } from './settings.js';
import { ICONS } from './icons.js';
import { dist, sub, add, mul, norm, rotate, cross, deg, rad, projSeg } from './geom.js';
import { fmtLen, fmtArea } from './format.js';

const svg = document.getElementById('canvas');
const hintEl = document.getElementById('hint');
const toastEl = document.getElementById('toast');

const ROOM_NAMES = ['Living', 'Comedor', 'Cocina', 'Dormitorio', 'Baño', 'Pasillo', 'Oficina', 'Logia', 'Terraza', 'Bodega'];

// ---------------- Estado de la interfaz ----------------
const ui = {
  tool: 'wall',        // 'wall' | 'half' | 'erase' | 'text' | null (mover)
  preview: null,
  eraseTarget: null,
  selected: null,      // pared con su panel abierto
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
      { id: 'text', label: 'Texto', icon: 'text', kind: 'tool' },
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
      { id: 'std', label: 'Estándar', icon: 'settings', kind: 'action', onClick: openStandards },
    ],
    onTool: (id) => {
      if (id === 'room') return startRoom();
      setTool(id === 'hand' ? null : id);
    },
  });
}

function updateButtons() {
  if (!buttons) return;
  buttons.hand.classList.toggle('active', ui.tool === null);
  for (const t of ['wall', 'half', 'room', 'text', 'erase']) buttons[t].classList.toggle('active', ui.tool === t);
  buttons.undo.disabled = !M.canUndo();
  buttons.redo.disabled = !M.canRedo();
  const alb = prefs.wallType === 'albanileria';
  setButton(buttons.type, alb ? ICONS.typeAlb : ICONS.typeTab, alb ? 'Albañilería' : 'Tabique');
  setButton(buttons.unit, `<span class="unit-icon">${prefs.unit}</span>`, 'Unidad');
  setButton(buttons.snap, prefs.snapAngle ? ICONS.snapOn : ICONS.snapOff, prefs.snapAngle ? 'Ángulo 15°' : 'Ángulo libre');
}

function setTool(t) {
  wallTool.reset();
  ui.tool = t;
  ui.eraseTarget = null;
  toolHint();
  redraw();
}

function toolHint() {
  if (ui.tool === 'wall' || ui.tool === 'half') {
    const pre = ui.tool === 'half' ? 'Media altura: ' : '';
    setHint(pre + (wallTool.pending?.firstDone
      ? 'toca el punto final de la pared'
      : 'toca o arrastra desde el inicio hasta el final. Toca un extremo libre (○) para seguir.').replace(/^./, (c) => (pre ? c : c.toUpperCase())));
  } else if (ui.tool === 'erase') setHint('Toca la pared o el texto que quieres borrar');
  else if (ui.tool === 'text') setHint('Toca donde quieres poner un texto, o arrastra uno para moverlo');
  else setHint('Arrastra una habitación o un texto para moverlo. Deja el dedo apretado para editar.');
}

function doUndo() { wallTool.reset(); if (M.undo()) { toolHint(); changed({ prompt: false }); } }
function doRedo() { wallTool.reset(); if (M.redo()) { toolHint(); changed({ prompt: false }); } }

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

function fitAll() {
  fitTo(Object.values(M.doc.nodes), toolbarWidth());
  applyView();
  redraw();
}

// ---------------- Búsquedas ----------------
const TOUCH_PX = 28; // radio de toque generoso para el dedo

function findNode(wp, maxPx = TOUCH_PX) {
  let best = null, bd = px(maxPx);
  for (const n of Object.values(M.doc.nodes)) {
    const d = dist(n, wp);
    if (d < bd) { bd = d; best = n; }
  }
  return best;
}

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

const newWallThick = () => M.stdThick(prefs.wallType);

const CLOSE_CM = 10; // cierre automático: a 10 cm o menos se une a la esquina existente

/** Esquina para el final de una pared nueva: la existente si está a ≤10 cm, o una nueva. */
function endNodeAt(e, startId) {
  let best = null, bd = CLOSE_CM + 1e-6;
  for (const n of Object.values(M.doc.nodes)) {
    if (n.id === startId) continue;
    const d = dist(n, e);
    if (d <= bd) { bd = d; best = n; }
  }
  // No duplicar una pared que ya une esas dos esquinas
  if (best && startId && M.wallsAt(startId).some((w) => w.a === best.id || w.b === best.id)) best = null;
  if (best) return best.id;
  // Si termina sobre otra pared (en "T"), esa pared se parte en dos tramos en ese punto.
  const hit = wallBodyAt(e, CLOSE_CM, startId);
  if (hit) return M.splitWall(hit.wall.id, hit.q);
  return M.addNode(e.x, e.y);
}

/** Pared cuyo cuerpo (no sus extremos) pasa a ≤ tol cm del punto. */
function wallBodyAt(p, tol, excludeNode) {
  let best = null;
  for (const w of M.wallList()) {
    if (excludeNode && (w.a === excludeNode || w.b === excludeNode)) continue;
    const A = M.doc.nodes[w.a], B = M.doc.nodes[w.b];
    const L = dist(A, B);
    const r = projSeg(p, A, B);
    if (r.d <= tol && r.t * L > 2 && (1 - r.t) * L > 2 && (!best || r.d < best.d)) best = { wall: w, q: r.q, d: r.d };
  }
  return best;
}

const wallKind = () => (ui.tool === 'half' ? 'half' : 'full');

// ---------------- Herramienta pared ----------------
const wallTool = {
  pending: null, // { start, startNode, firstDone }
  drag: null,    // { downS, cur, moved }

  reset() { this.pending = null; this.drag = null; ui.preview = null; },

  down(sp, wp) {
    if (!this.pending) {
      const n = findNode(wp);
      if (n) this.pending = { start: { x: n.x, y: n.y }, startNode: n.id, firstDone: false };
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

  move(sp, wp) {
    if (!this.drag) return;
    if (dist(sp, this.drag.downS) > 12) this.drag.moved = true;
    this.drag.cur = wp;
    this.showDrag();
  },

  showDrag() {
    const p = this.pending;
    const showEnd = this.drag && (this.drag.moved || p.firstDone);
    ui.preview = { start: p.start, end: showEnd ? this.drag.cur : null };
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
  const target = findNode(end);
  let ang;
  if (target && target.id !== p.startNode) ang = deg(Math.atan2(target.y - p.start.y, target.x - p.start.x));
  else {
    ang = deg(Math.atan2(end.y - p.start.y, end.x - p.start.x));
    if (prefs.snapAngle) ang = Math.round(ang / 15) * 15;
  }
  const dir = { x: Math.cos(rad(ang)), y: Math.sin(rad(ang)) };
  const t = newWallThick();

  const showPreview = (v) => {
    if (v.len > 0) ui.preview = { start: p.start, end: add(p.start, mul(dir, v.len)), thick: t, label: fmtLen(v.len) };
    else ui.preview = { start: p.start, end: add(p.start, mul(dir, Math.max(dist(p.start, end), 1))) };
    render(ui);
  };

  const kind = wallKind();
  setHint('Escribe el largo de la pared');
  openMeasureDialog({
    title: kind === 'half' ? 'Pared a media altura' : 'Nueva pared',
    fields: [{ key: 'len', label: 'Largo', unit: 'cm', min: 1, max: 100000 }],
    onChange: showPreview,
    onOk: (v) => {
      M.checkpoint();
      let a = p.startNode;
      if (!a) a = p.startWall && M.doc.walls[p.startWall] ? M.splitWall(p.startWall, p.start) : M.addNode(p.start.x, p.start.y);
      const e = add(p.start, mul(dir, v.len));
      const b = endNodeAt(e, a);
      M.addWall(a, b, v.len, { type: prefs.wallType, kind });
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

  const dirFor = (v) => {
    const turn = 180 - v.angle; // ángulo entre paredes: 180 = sigue recto
    return rotate(info.dir, v.side === 'left' ? -turn : turn);
  };
  const showPreview = (v) => {
    if (!(v.angle > 0 && v.angle < 360)) { ui.preview = { start, end: null }; render(ui); return; }
    const dir = dirFor(v);
    if (v.len > 0) ui.preview = { start, end: add(start, mul(dir, v.len)), thick: t, label: fmtLen(v.len) };
    else ui.preview = { start, end: add(start, mul(dir, px(120))) };
    render(ui);
  };

  const kind = wallKind();
  setHint('Escribe el largo y el ángulo');
  openMeasureDialog({
    title: kind === 'half' ? 'Seguir (media altura)' : 'Seguir pared',
    note: '90° = esquina recta · 180° = sigue derecho',
    fields: [
      { key: 'len', label: 'Largo', unit: 'cm', min: 1, max: 100000 },
      { key: 'angle', label: 'Ángulo', unit: '°', value: 90, min: 1, max: 359, chips: [45, 90, 135, 180] },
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
      const e = add(start, mul(dirFor(v), v.len));
      const b = endNodeAt(e, nodeId);
      M.addWall(nodeId, b, v.len, { type: prefs.wallType, kind });
      ui.preview = null;
      toolHint();
      changed();
    },
    onCancel: () => { ui.preview = null; toolHint(); redraw(); },
  });
}

// ---------------- Habitación rectangular ----------------
function startRoom() {
  wallTool.reset();
  ui.tool = 'room';
  ui.eraseTarget = null;
  updateButtons();
  const H = svg.clientHeight;
  const left = toolbarWidth();
  // Centro del área visible que no tapa el panel de medidas
  const W = svg.clientWidth - (svg.clientWidth > 700 ? 300 : 0);
  const c = toWorld({ x: left + (W - left) / 2, y: H / 2 });
  const t = newWallThick();

  const rectFor = (v) => {
    const L = v.len > 0 ? v.len : 100, A = v.wid > 0 ? v.wid : 100;
    return { x: c.x - L / 2, y: c.y - A / 2, w: L, h: A, t };
  };
  const finish = () => { ui.preview = null; ui.tool = null; toolHint(); redraw(); };

  setHint('Escribe el largo y el ancho interiores');
  openMeasureDialog({
    title: 'Habitación',
    note: 'Medidas interiores',
    fields: [
      { key: 'len', label: 'Largo (horizontal)', unit: 'cm', value: 100, min: 1, max: 100000 },
      { key: 'wid', label: 'Ancho (vertical)', unit: 'cm', value: 100, min: 1, max: 100000 },
    ],
    onChange: (v) => { ui.preview = { rect: rectFor(v) }; render(ui); },
    onOk: (v) => {
      const r = rectFor(v);
      M.checkpoint();
      const tl = M.addNode(r.x, r.y);
      const tr = M.addNode(r.x + r.w, r.y);
      const br = M.addNode(r.x + r.w, r.y + r.h);
      const bl = M.addNode(r.x, r.y + r.h);
      const type = prefs.wallType;
      M.addWall(tl, tr, r.w, { type });
      M.addWall(tr, br, r.h, { type });
      M.addWall(br, bl, r.w, { type });
      M.addWall(bl, tl, r.h, { type });
      ui.preview = null; ui.tool = null; toolHint();
      changed();
    },
    onCancel: finish,
  });
}

// ---------------- Panel de pared (dedo apretado) ----------------
function openWallPanel(w) {
  ui.selected = w.id;
  render(ui);
  const typeName = (t) => (t === 'albanileria' ? 'albañilería' : 'tabique');
  openMeasureDialog({
    title: w.kind === 'half' ? 'Pared a media altura' : 'Pared',
    fields: [
      { key: 'len', label: 'Largo', unit: 'cm', value: w.len, min: 1, max: 100000 },
      { key: 'height', label: 'Alto', unit: 'cm', value: M.wallHeight(w), min: 1, max: 10000 },
      { key: 'thick', label: 'Grosor', unit: 'cm', value: M.wallThick(w), min: 1, max: 200 },
    ],
    segments: [
      {
        key: 'type', value: w.type, choices: [
          { value: 'tabique', label: 'Tabique' },
          { value: 'albanileria', label: 'Albañilería' },
        ],
      },
      {
        key: 'kind', value: w.kind, choices: [
          { value: 'full', label: 'Completa' },
          { value: 'half', label: 'Media altura' },
        ],
      },
    ],
    info: (v) => {
      const a = (v.len > 0 && v.height > 0) ? fmtArea(v.len * v.height) : '—';
      return `Superficie (una cara): <b>${a}</b>`;
    },
    onChange: (v, api) => {
      // Si cambia el tipo y no se escribió un grosor a mano, se usa el estándar del tipo nuevo.
      if (v.touched.has('type') && !v.touched.has('thick') && w.thick == null) api.setField('thick', M.stdThick(v.type));
      if (v.touched.has('kind') && !v.touched.has('height') && w.height == null) {
        api.setField('height', v.kind === 'half' ? settings.halfHeight : settings.wallHeight);
      }
    },
    onOk: (v) => {
      const cur = M.doc.walls[w.id];
      ui.selected = null;
      if (!cur) return redraw();
      M.checkpoint();
      if (v.touched.has('type')) cur.type = v.type;
      if (v.touched.has('kind')) cur.kind = v.kind;
      if (v.touched.has('thick')) cur.thick = v.thick;
      if (v.touched.has('height')) cur.height = v.height;
      if (v.touched.has('len') && v.len !== cur.len) M.setWallLength(cur, v.len);
      toolHint();
      changed();
    },
    onCancel: () => { ui.selected = null; toolHint(); redraw(); },
  });
  setHint(`Pared de ${typeName(w.type)}`);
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
  target(wp) { return findText(wp)?.id || findWall(wp)?.id || null; },
  down(sp, wp) { ui.eraseTarget = this.target(wp); render(ui); },
  move(sp, wp) {
    const id = this.target(wp);
    if (id !== ui.eraseTarget) { ui.eraseTarget = id; render(ui); }
  },
  up() {
    const id = ui.eraseTarget;
    ui.eraseTarget = null;
    if (!id) return render(ui);
    M.checkpoint();
    if (M.doc.texts[id]) delete M.doc.texts[id];
    else M.deleteWall(id);
    changed();
  },
  cancelGesture() { ui.eraseTarget = null; render(ui); },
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
  return { type: 'move', roomId: rf.room.id, downS: sp, w0: wp, ids: [], texts: [], orig: {}, moved: false };
}

/** Al empezar a mover: suelta la habitación de sus vecinas y anota qué va con ella. */
function prepareRoomDrag(g) {
  const faceOfRoom = () => roomFaces().find((rf) => rf.room.id === g.roomId)?.face;
  if (detachRoom(faceOfRoom())) { rebuild(); syncRooms(); }
  const face = faceOfRoom();
  if (!face) return;
  g.ids = movingNodes(face);
  // Cada texto va con el espacio en el que está, si ese espacio se mueve
  const goes = new Set(g.ids);
  g.texts = Object.values(M.doc.texts)
    .filter((t) => roomAt(t)?.face.hs.every((h) => goes.has(h.from)))
    .map((t) => t.id);
  for (const id of g.ids) g.orig[id] = { x: M.doc.nodes[id].x, y: M.doc.nodes[id].y };
  for (const id of g.texts) g.orig[id] = { x: M.doc.texts[id].x, y: M.doc.texts[id].y };
}

function moveDrag(g, sp) {
  if (!g.moved) {
    if (dist(sp, g.downS) < 12) return;
    g.moved = true;
    M.checkpoint();
    if (g.roomId) { prepareRoomDrag(g); ui.selectedRoom = g.roomId; }
  }
  const wp = toWorld(sp);
  const dx = wp.x - g.w0.x, dy = wp.y - g.w0.y;
  for (const id of g.ids) { const n = M.doc.nodes[id]; n.x = g.orig[id].x + dx; n.y = g.orig[id].y + dy; }
  for (const id of g.texts) { const t = M.doc.texts[id]; t.x = g.orig[id].x + dx; t.y = g.orig[id].y + dy; }
  render(ui);
}

function endDrag(g) {
  ui.selectedRoom = null;
  if (g.moved) changed({ prompt: false });
}
// ---------------- Gestos ----------------
const pointers = new Map();
let gesture = null; // { type: 'tool' | 'pinch' | 'pan' | 'move' | 'none', ... }
let longPress = null;
const LONG_MS = 550;

function activeTool() {
  if (ui.tool === 'wall' || ui.tool === 'half') return wallTool;
  if (ui.tool === 'erase') return eraseTool;
  if (ui.tool === 'text') return textTool;
  return null;
}

function cancelLongPress() {
  if (longPress) { clearTimeout(longPress.timer); longPress = null; }
}

function startLongPress(sp) {
  cancelLongPress();
  const wp = toWorld(sp);
  longPress = {
    sp,
    timer: setTimeout(() => {
      longPress = null;
      if (isDialogOpen()) return;
      // Prioridad: texto, pared, habitación (tocando su interior)
      const t = findText(wp);
      const w = t ? null : findWall(wp);
      const rf = t || w ? null : roomAt(wp);
      if (!t && !w && !rf) return;
      if (gesture?.type === 'tool') activeTool()?.cancelGesture();
      gesture = { type: 'none' };
      navigator.vibrate?.(30);
      if (t) editText(t);
      else if (w) openWallPanel(w);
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
    gesture = startTextDrag(sp, toWorld(sp)) || startRoomDrag(sp, toWorld(sp)) || { type: 'pan', last: sp };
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
fitTo(Object.values(M.doc.nodes), toolbarWidth());
applyView();
toolHint();
changed({ prompt: false });

window.addEventListener('resize', () => render(ui));

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// Acceso para pruebas desde la consola
window.__croquis = { M, view, ui };
