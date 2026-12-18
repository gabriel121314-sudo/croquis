// Croquis de terreno — etapa 1: lienzo, barra, paredes, goma, deshacer/rehacer.
import * as M from './model.js';
import { view, applyView, toWorld, screenPoint, setScaleAround, zoomAt, fitTo } from './view.js';
import { render, px } from './render.js';
import { buildToolbar, toolbarWidth } from './toolbar.js';
import { openMeasureDialog, isDialogOpen } from './dialog.js';
import { prefs, savePrefs } from './settings.js';
import { ICONS } from './icons.js';
import { dist, sub, add, mul, norm, rotate, cross, deg, rad, projSeg } from './geom.js';
import { fmtLen } from './format.js';

const svg = document.getElementById('canvas');
const hintEl = document.getElementById('hint');
const toastEl = document.getElementById('toast');

// ---------------- Estado de la interfaz ----------------
const ui = {
  tool: 'wall',        // 'wall' | 'erase' | null (mano)
  preview: null,       // { start, end, thick?, label? }
  eraseTarget: null,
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
  toastTimer = setTimeout(() => (toastEl.hidden = true), 1800);
}

function changed() { M.saveLocal(); redraw(); }

// ---------------- Barra de herramientas ----------------
let buttons;
function setupToolbar() {
  buttons = buildToolbar(
    [
      { id: 'hand', label: 'Mover', icon: 'hand', kind: 'tool' },
      { id: 'wall', label: 'Pared', icon: 'wall', kind: 'tool' },
      { id: 'erase', label: 'Goma', icon: 'eraser', kind: 'tool' },
      { sep: true },
      { id: 'undo', label: 'Deshacer', icon: 'undo', kind: 'action', onClick: doUndo },
      { id: 'redo', label: 'Rehacer', icon: 'redo', kind: 'action', onClick: doRedo },
      { sep: true },
      { id: 'snap', label: 'Ángulo 15°', icon: 'snapOn', kind: 'action', onClick: toggleSnap },
      { id: 'fit', label: 'Encuadrar', icon: 'fit', kind: 'action', onClick: fitAll },
    ],
    { onTool: (id) => setTool(id === 'hand' ? null : id) }
  );
}

function updateButtons() {
  if (!buttons) return;
  buttons.hand.classList.toggle('active', ui.tool === null);
  buttons.wall.classList.toggle('active', ui.tool === 'wall');
  buttons.erase.classList.toggle('active', ui.tool === 'erase');
  buttons.undo.disabled = !M.canUndo();
  buttons.redo.disabled = !M.canRedo();
  buttons.snap.innerHTML = `${prefs.snapAngle ? ICONS.snapOn : ICONS.snapOff}<span>${prefs.snapAngle ? 'Ángulo 15°' : 'Ángulo libre'}</span>`;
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

function findWall(wp) {
  let best = null, bd = Infinity;
  for (const w of M.wallList()) {
    const A = M.doc.nodes[w.a], B = M.doc.nodes[w.b];
    const { d } = projSeg(wp, A, B);
    const lim = M.wallThick(w) / 2 + px(22);
    if (d < lim && d < bd) { bd = d; best = w; }
  }
  return best;
}

/** Pared única que llega a un extremo libre, y su dirección de llegada. */
function endInfo(nodeId) {
  const ws = M.wallsAt(nodeId);
  if (ws.length !== 1) return null;
  const w = ws[0];
  const other = M.doc.nodes[w.a === nodeId ? w.b : w.a];
  const n = M.doc.nodes[nodeId];
  return { wall: w, dir: norm(sub(n, other)) };
}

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
      // Toque simple
      if (isFreeEnd) { this.pending = null; openContinue(p.startNode, null); return; }
      p.firstDone = true;
      ui.preview = { start: p.start, end: null };
      toolHint();
      render(ui);
      return;
    }
    const end = d.cur;
    if (dist(end, p.start) < px(15)) { // demasiado cerca: esperar otro toque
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

function defaultThick() { return M.wallThick({ type: 'tabique', thick: null }); }

function openNewWall(p, end) {
  let ang = deg(Math.atan2(end.y - p.start.y, end.x - p.start.x));
  if (prefs.snapAngle) ang = Math.round(ang / 15) * 15;
  const dir = { x: Math.cos(rad(ang)), y: Math.sin(rad(ang)) };
  const t = defaultThick();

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
      M.addWall(a, b, v.len);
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
  const t = defaultThick();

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
    side,
    onChange: showPreview,
    onOk: (v) => {
      M.checkpoint();
      const e = add(start, mul(dirFor(v), v.len));
      const b = M.addNode(e.x, e.y);
      M.addWall(nodeId, b, v.len);
      ui.preview = null;
      toolHint();
      changed();
    },
    onCancel: () => { ui.preview = null; toolHint(); redraw(); },
  });
}

// ---------------- Herramienta goma ----------------
const eraseTool = {
  down(sp, wp) { ui.eraseTarget = findWall(wp)?.id || null; this.downS = sp; render(ui); },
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

function activeTool() {
  if (ui.tool === 'wall') return wallTool;
  if (ui.tool === 'erase') return eraseTool;
  return null;
}

function startPinch() {
  const [p1, p2] = [...pointers.values()];
  const m = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
  gesture = { type: 'pinch', d0: Math.max(dist(p1, p2), 1), w0: toWorld(m), s0: view.s };
}

function startPan(sp) {
  gesture = { type: 'pan', last: sp };
}

svg.addEventListener('pointerdown', (e) => {
  if (e.pointerType === 'mouse' && e.button !== 0 && e.button !== 2) return;
  try { svg.setPointerCapture(e.pointerId); } catch { /* puntero sintético */ }
  const sp = screenPoint(e);
  pointers.set(e.pointerId, sp);

  if (pointers.size === 2) {
    if (gesture?.type === 'tool') activeTool()?.cancelGesture();
    startPinch();
    return;
  }
  if (pointers.size > 2) return;

  // Un dedo
  if (isDialogOpen() || e.button === 2 || !activeTool()) { startPan(sp); return; }
  gesture = { type: 'tool' };
  activeTool().down(sp, toWorld(sp));
});

svg.addEventListener('pointermove', (e) => {
  if (!pointers.has(e.pointerId)) return;
  const sp = screenPoint(e);
  pointers.set(e.pointerId, sp);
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
  if (!gesture) return;

  if (gesture.type === 'tool') {
    if (cancelled) activeTool()?.cancelGesture();
    else activeTool()?.up(sp, toWorld(sp));
    gesture = null;
  } else if (gesture.type === 'pinch') {
    // Al levantar un dedo del pellizco, el otro no dibuja nada hasta soltarlo.
    gesture = pointers.size ? { type: 'none' } : null;
  } else if (!pointers.size) {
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

// Evita el zoom del navegador con gestos en iOS/Android fuera del lienzo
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
