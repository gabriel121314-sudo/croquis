// Croquis de terreno — etapas 1 y 2.
import * as M from './model.js';
import { view, applyView, toWorld, screenPoint, setScaleAround, zoomAt, fitTo } from './view.js';
import { render, px } from './render.js';
import { wallAt } from './topology.js';
import { buildToolbar, setButton, toolbarWidth } from './toolbar.js';
import { openMeasureDialog, isDialogOpen } from './dialog.js';
import { settings, saveSettings, prefs, savePrefs } from './settings.js';
import { ICONS } from './icons.js';
import { dist, sub, add, mul, norm, rotate, cross, deg, rad } from './geom.js';
import { fmtLen, fmtArea } from './format.js';

const svg = document.getElementById('canvas');
const hintEl = document.getElementById('hint');
const toastEl = document.getElementById('toast');

// ---------------- Estado de la interfaz ----------------
const ui = {
  tool: 'wall',        // 'wall' | 'erase' | null (mover)
  preview: null,
  eraseTarget: null,
  selected: null,      // pared con su panel abierto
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

function changed() { M.saveLocal(); redraw(); }

// ---------------- Barras ----------------
let buttons;
function setupToolbar() {
  buttons = buildToolbar({
    left: [
      { id: 'hand', label: 'Mover', icon: 'hand', kind: 'tool' },
      { id: 'wall', label: 'Pared', icon: 'wall', kind: 'tool' },
      { id: 'room', label: 'Habitación', icon: 'room', kind: 'tool' },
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
  buttons.wall.classList.toggle('active', ui.tool === 'wall');
  buttons.room.classList.toggle('active', ui.tool === 'room');
  buttons.erase.classList.toggle('active', ui.tool === 'erase');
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
  if (ui.tool === 'wall') {
    setHint(wallTool.pending?.firstDone
      ? 'Toca el punto final de la pared'
      : 'Toca o arrastra desde el inicio hasta el final. Toca un extremo libre (○) para seguir.');
  } else if (ui.tool === 'erase') setHint('Toca la pared que quieres borrar');
  else setHint('');
}

function doUndo() { wallTool.reset(); if (M.undo()) { toolHint(); redraw(); } }
function doRedo() { wallTool.reset(); if (M.redo()) { toolHint(); redraw(); } }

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

// ---------------- Herramienta pared ----------------
const wallTool = {
  pending: null, // { start, startNode, firstDone }
  drag: null,    // { downS, cur, moved }

  reset() { this.pending = null; this.drag = null; ui.preview = null; },

  down(sp, wp) {
    if (!this.pending) {
      const n = findNode(wp);
      this.pending = { start: n ? { x: n.x, y: n.y } : wp, startNode: n ? n.id : null, firstDone: false };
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
  let ang = deg(Math.atan2(end.y - p.start.y, end.x - p.start.x));
  if (prefs.snapAngle) ang = Math.round(ang / 15) * 15;
  const dir = { x: Math.cos(rad(ang)), y: Math.sin(rad(ang)) };
  const t = newWallThick();

  const showPreview = (v) => {
    if (v.len > 0) ui.preview = { start: p.start, end: add(p.start, mul(dir, v.len)), thick: t, label: fmtLen(v.len) };
    else ui.preview = { start: p.start, end: add(p.start, mul(dir, Math.max(dist(p.start, end), 1))) };
    render(ui);
  };

  setHint('Escribe el largo de la pared');
  openMeasureDialog({
    title: 'Nueva pared',
    note: 'Largo interior medido en terreno.',
    fields: [{ key: 'len', label: 'Largo', unit: 'cm', min: 1, max: 100000 }],
    onChange: showPreview,
    onOk: (v) => {
      M.checkpoint();
      const a = p.startNode || M.addNode(p.start.x, p.start.y);
      const e = add(p.start, mul(dir, v.len));
      const b = M.addNode(e.x, e.y);
      M.addWall(a, b, v.len, { type: prefs.wallType });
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

  setHint('Escribe el largo y el ángulo');
  openMeasureDialog({
    title: 'Seguir pared',
    note: 'Ángulo entre la pared anterior y la nueva (90° = esquina recta, 180° = sigue derecho).',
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
      const b = M.addNode(e.x, e.y);
      M.addWall(nodeId, b, v.len, { type: prefs.wallType });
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
  const W = svg.clientWidth - (svg.clientWidth > 700 ? 360 : 0);
  const c = toWorld({ x: left + (W - left) / 2, y: H / 2 });
  const t = newWallThick();

  const rectFor = (v) => {
    const L = v.len > 0 ? v.len : 100, A = v.wid > 0 ? v.wid : 100;
    return { x: c.x - L / 2, y: c.y - A / 2, w: L, h: A, t };
  };
  const finish = () => { ui.preview = null; ui.tool = null; toolHint(); redraw(); };

  setHint('Escribe el largo y el ancho interiores');
  openMeasureDialog({
    title: 'Habitación rectangular',
    note: 'Medidas interiores. Después puedes editar cada pared por separado.',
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
      M.saveLocal();
      finish();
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
    segments: [{
      key: 'type', label: 'Tipo', value: w.type, choices: [
        { value: 'tabique', label: 'Tabique' },
        { value: 'albanileria', label: 'Albañilería' },
      ],
    }],
    info: (v) => {
      const a = (v.len > 0 && v.height > 0) ? fmtArea(v.len * v.height) : '—';
      return `Superficie de esta pared (una cara):<br><b>${a}</b>`;
    },
    onChange: (v, api) => {
      // Si cambia el tipo y no se escribió un grosor a mano, se usa el estándar del tipo nuevo.
      if (v.touched.has('type') && !v.touched.has('thick') && w.thick == null) api.setField('thick', M.stdThick(v.type));
    },
    onOk: (v) => {
      const cur = M.doc.walls[w.id];
      ui.selected = null;
      if (!cur) return redraw();
      M.checkpoint();
      if (v.touched.has('type')) cur.type = v.type;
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

// ---------------- Herramienta goma ----------------
const eraseTool = {
  down(sp, wp) { ui.eraseTarget = findWall(wp)?.id || null; render(ui); },
  move(sp, wp) {
    const id = findWall(wp)?.id || null;
    if (id !== ui.eraseTarget) { ui.eraseTarget = id; render(ui); }
  },
  up() {
    const id = ui.eraseTarget;
    ui.eraseTarget = null;
    if (id) { M.checkpoint(); M.deleteWall(id); changed(); }
    else render(ui);
  },
  cancelGesture() { ui.eraseTarget = null; render(ui); },
};

// ---------------- Gestos ----------------
const pointers = new Map();
let gesture = null; // { type: 'tool' | 'pinch' | 'pan' | 'none', ... }
let longPress = null;
const LONG_MS = 550;

function activeTool() {
  if (ui.tool === 'wall') return wallTool;
  if (ui.tool === 'erase') return eraseTool;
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
      const w = findWall(wp);
      if (!w || isDialogOpen()) return;
      if (gesture?.type === 'tool') activeTool()?.cancelGesture();
      gesture = { type: 'none' };
      navigator.vibrate?.(30);
      openWallPanel(w);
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
    startPinch();
    return;
  }
  if (pointers.size > 2) return;

  // Un dedo
  if (isDialogOpen() || e.button === 2) { gesture = { type: 'pan', last: sp }; return; }
  startLongPress(sp);
  if (!activeTool()) { gesture = { type: 'pan', last: sp }; return; }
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
redraw();

window.addEventListener('resize', () => render(ui));

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

// Acceso para pruebas desde la consola
window.__croquis = { M, view, ui };
