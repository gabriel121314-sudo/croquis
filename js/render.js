// Dibuja el croquis en SVG a partir del modelo.
import { doc, degree } from './model.js';
import { view } from './view.js';
import { sub, add, mul, norm, deg } from './geom.js';
import { fmtLen, fmtArea } from './format.js';
import { rebuild } from './topology.js';
import { roomFaces, roomCenter } from './rooms.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const layerRooms = document.getElementById('layer-rooms');
const layerOutline = document.getElementById('layer-outline');
const layerFill = document.getElementById('layer-fill');
const layerLabels = document.getElementById('layer-labels');
const layerOverlay = document.getElementById('layer-overlay');

/** Tamaño de letra en cm del mundo, limitado para que en pantalla sea legible. */
export function labelSize() {
  const s = view.s;
  return Math.min(Math.max(16, 12 / s), 24 / s);
}
/** Convierte píxeles de pantalla a cm del mundo. */
export const px = (n) => n / view.s;

const f = (n) => Math.round(n * 100) / 100;
const pts = (arr) => arr.map((p) => `${f(p.x)},${f(p.y)}`).join(' ');

/** Rectángulo simple de una pared (para vistas previas). */
function simplePoly(A, B, t) {
  const u = norm(sub(B, A));
  const n = { x: -u.y, y: u.x };
  const h = t / 2;
  return [add(A, mul(n, h)), add(B, mul(n, h)), add(B, mul(n, -h)), add(A, mul(n, -h))];
}

/** Texto paralelo a AB, desplazado `off` en la dirección `nrm` y siempre legible (no al revés). */
function textAt(A, B, nrm, off, text, cls, fs) {
  const u = norm(sub(B, A));
  let ang = deg(Math.atan2(u.y, u.x));
  if (ang > 90 || ang <= -90) ang += 180;
  const mid = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
  const p = add(mid, mul(nrm, off));
  return `<text class="${cls}" x="${f(p.x)}" y="${f(p.y)}" font-size="${f(fs)}" stroke-width="${f(fs * 0.25)}"
    text-anchor="middle" dominant-baseline="central" transform="rotate(${f(ang)} ${f(p.x)} ${f(p.y)})">${text}</text>`;
}

/** Normal "hacia arriba" del texto según su orientación legible. */
function upNormal(A, B) {
  const u = norm(sub(B, A));
  let ang = Math.atan2(u.y, u.x);
  if (ang > Math.PI / 2 || ang <= -Math.PI / 2) ang += Math.PI;
  return { x: Math.sin(ang), y: -Math.cos(ang) };
}

export function render(ui = {}) {
  const G = rebuild();
  const fs = labelSize();
  let rooms = '', outline = '', fill = '', labels = '', overlay = '';

  // Habitaciones: nombre arriba y área de piso al centro
  for (const { room, face } of roomFaces()) {
    if (ui.selectedRoom === room.id) rooms += `<polygon class="room-sel" points="${pts(face.poly)}"/>`;
    const c = roomCenter(face.poly);
    labels += `<text class="room-area" x="${f(c.x)}" y="${f(c.y)}" font-size="${f(fs)}" stroke-width="${f(fs * 0.3)}"
      text-anchor="middle" dominant-baseline="central">${fmtArea(face.area)}</text>`;
    const nm = room.name || 'Sin nombre';
    labels += `<text class="room-name ${room.name ? '' : 'empty'}" x="${f(c.x)}" y="${f(c.y - fs * 1.3)}" font-size="${f(fs * 1.2)}"
      stroke-width="${f(fs * 0.3)}" text-anchor="middle" dominant-baseline="central">${esc(nm)}</text>`;
  }

  // Textos libres
  for (const t of Object.values(doc.texts)) {
    const cls = 'free-text' + (ui.eraseTarget === t.id ? ' erase-target' : '');
    labels += `<text class="${cls}" x="${f(t.x)}" y="${f(t.y)}" font-size="${f(fs * 1.1)}" stroke-width="${f(fs * 0.3)}"
      text-anchor="middle" dominant-baseline="central">${esc(t.text)}</text>`;
  }

  for (const id in G.geo) {
    const g = G.geo[id];
    const w = g.w;
    const p = pts(g.poly);
    let cls = 'wall-fill ' + (w.type === 'albanileria' ? 'alb' : 'tab') + (w.kind === 'half' ? ' half' : '');
    if (ui.eraseTarget === w.id) cls += ' erase-target';
    if (ui.selected === w.id) cls += ' selected';
    outline += `<polygon class="wall-outline" points="${p}"/>`;
    fill += `<polygon class="${cls}" points="${p}"/>`;

    // Largo: dentro de la habitación; a ambos lados si separa dos espacios; arriba si está suelta.
    const gap = fs * 0.8;
    const txt = fmtLen(w.len);
    if (g.roomSide !== 0) {
      labels += textAt(g.A, g.B, mul(g.n, g.roomSide), gap, txt, 'wall-label', fs);
    } else if (g.shared) {
      labels += textAt(g.A, g.B, g.n, g.o2 + gap, txt, 'wall-label', fs);
      labels += textAt(g.A, g.B, mul(g.n, -1), -g.o1 + gap, txt, 'wall-label', fs);
    } else {
      labels += textAt(g.A, g.B, upNormal(g.A, g.B), g.t / 2 + gap, txt, 'wall-label', fs);
    }
  }

  // Extremos libres: se puede seguir dibujando desde ahí.
  if (ui.tool === 'wall' || ui.tool === 'half') {
    const r = px(11);
    for (const n of Object.values(doc.nodes)) {
      if (degree(n.id) === 1) {
        overlay += `<circle class="endpoint" cx="${f(n.x)}" cy="${f(n.y)}" r="${f(r)}" stroke-width="${f(px(3))}"/>`;
      }
    }
  }

  const pv = ui.preview;
  if (pv?.rect) {
    const { x, y, w, h, t } = pv.rect;
    overlay += `<rect class="preview-room-out" x="${f(x - t)}" y="${f(y - t)}" width="${f(w + 2 * t)}" height="${f(h + 2 * t)}"/>`;
    overlay += `<rect class="preview-room-in" x="${f(x)}" y="${f(y)}" width="${f(w)}" height="${f(h)}" stroke-width="${f(px(2))}"/>`;
    overlay += textAt({ x, y }, { x: x + w, y }, { x: 0, y: 1 }, fs * 0.8, fmtLen(w), 'preview-label', fs);
    overlay += textAt({ x, y }, { x, y: y + h }, { x: 1, y: 0 }, fs * 0.8, fmtLen(h), 'preview-label', fs);
  } else if (pv) {
    if (pv.end) {
      if (pv.thick) {
        overlay += `<polygon class="preview-wall" points="${pts(simplePoly(pv.start, pv.end, pv.thick))}"/>`;
      } else {
        overlay += `<line class="preview-line" x1="${f(pv.start.x)}" y1="${f(pv.start.y)}" x2="${f(pv.end.x)}" y2="${f(pv.end.y)}"
          stroke-width="${f(px(3))}" stroke-dasharray="${f(px(10))} ${f(px(8))}"/>`;
      }
      if (pv.label) overlay += textAt(pv.start, pv.end, upNormal(pv.start, pv.end), (pv.thick || 0) / 2 + fs * 0.8, pv.label, 'preview-label', fs);
    }
    overlay += `<circle class="start-mark" cx="${f(pv.start.x)}" cy="${f(pv.start.y)}" r="${f(px(8))}"/>`;
  }

  layerRooms.innerHTML = rooms;
  layerOutline.innerHTML = outline;
  layerFill.innerHTML = fill;
  layerLabels.innerHTML = labels;
  layerOverlay.innerHTML = overlay;
}
