// Dibuja el croquis en SVG a partir del modelo.
import { doc, wallList, degree, wallThick } from './model.js';
import { view } from './view.js';
import { sub, add, mul, norm, deg } from './geom.js';
import { fmtLen } from './format.js';

const layerWalls = document.getElementById('layer-walls');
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

/** Polígono de una pared. Por ahora el grosor va centrado en la línea. */
function wallPolygon(A, B, t, extA, extB) {
  const u = norm(sub(B, A));
  const n = { x: -u.y, y: u.x };
  const h = t / 2;
  const a = add(A, mul(u, -extA));
  const b = add(B, mul(u, extB));
  const pts = [add(a, mul(n, h)), add(b, mul(n, h)), add(b, mul(n, -h)), add(a, mul(n, -h))];
  return pts.map((p) => `${f(p.x)},${f(p.y)}`).join(' ');
}

function textAlong(A, B, offset, text, cls, fs) {
  const u = norm(sub(B, A));
  let ang = deg(Math.atan2(u.y, u.x));
  if (ang > 90 || ang <= -90) ang += 180;
  const r = ang * Math.PI / 180;
  const up = { x: Math.sin(r), y: -Math.cos(r) }; // normal "hacia arriba" del texto
  const mid = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
  const p = add(mid, mul(up, offset));
  return `<text class="${cls}" x="${f(p.x)}" y="${f(p.y)}" font-size="${f(fs)}" stroke-width="${f(fs * 0.25)}"
    text-anchor="middle" dominant-baseline="central" transform="rotate(${f(ang)} ${f(p.x)} ${f(p.y)})">${text}</text>`;
}

export function render(ui = {}) {
  const fs = labelSize();
  let walls = '', labels = '', overlay = '';

  for (const w of wallList()) {
    const A = doc.nodes[w.a], B = doc.nodes[w.b];
    if (!A || !B) continue;
    const t = wallThick(w);
    const extA = degree(w.a) > 1 ? t / 2 : 0;
    const extB = degree(w.b) > 1 ? t / 2 : 0;
    const cls = 'wall' + (ui.eraseTarget === w.id ? ' erase-target' : '');
    walls += `<polygon class="${cls}" points="${wallPolygon(A, B, t, extA, extB)}"/>`;
    labels += textAlong(A, B, t / 2 + fs * 0.75, fmtLen(w.len), 'wall-label', fs);
  }

  // Extremos libres: se puede seguir dibujando desde ahí.
  if (ui.tool === 'wall') {
    const r = px(11);
    for (const n of Object.values(doc.nodes)) {
      if (degree(n.id) === 1) {
        overlay += `<circle class="endpoint" cx="${f(n.x)}" cy="${f(n.y)}" r="${f(r)}" stroke-width="${f(px(3))}"/>`;
      }
    }
  }

  const pv = ui.preview;
  if (pv) {
    if (pv.end) {
      if (pv.thick) {
        overlay += `<polygon class="preview-wall" points="${wallPolygon(pv.start, pv.end, pv.thick, 0, 0)}"/>`;
      } else {
        overlay += `<line class="preview-line" x1="${f(pv.start.x)}" y1="${f(pv.start.y)}" x2="${f(pv.end.x)}" y2="${f(pv.end.y)}"
          stroke-width="${f(px(3))}" stroke-dasharray="${f(px(10))} ${f(px(8))}"/>`;
      }
      if (pv.label) overlay += textAlong(pv.start, pv.end, (pv.thick || 0) / 2 + fs * 0.75, pv.label, 'preview-label', fs);
    }
    overlay += `<circle class="start-mark" cx="${f(pv.start.x)}" cy="${f(pv.start.y)}" r="${f(px(8))}"/>`;
  }

  layerWalls.innerHTML = walls;
  layerLabels.innerHTML = labels;
  layerOverlay.innerHTML = overlay;
}
