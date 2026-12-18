// Dibuja el croquis en SVG a partir del modelo.
import { doc, degree } from './model.js';
import { view } from './view.js';
import { sub, add, mul, norm, deg, cross, dist } from './geom.js';
import { fmtLen, fmtArea } from './format.js';
import { rebuild } from './topology.js';
import { roomFaces, roomCenter } from './rooms.js';
import { span, markPoint } from './openings.js';
import { hkey } from './topology.js';

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const layerRooms = document.getElementById('layer-rooms');
const layerOutline = document.getElementById('layer-outline');
const layerFill = document.getElementById('layer-fill');
const svgRoot = document.getElementById('canvas');
const layerOpenings = document.getElementById('layer-openings');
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
function textAt(A, B, nrm, off, text, cls, fs, locked) {
  const u = norm(sub(B, A));
  let ang = deg(Math.atan2(u.y, u.x));
  if (ang > 90 || ang <= -90) ang += 180;
  const mid = { x: (A.x + B.x) / 2, y: (A.y + B.y) / 2 };
  const p = add(mid, mul(nrm, off));
  let lock = '';
  if (locked) {
    // Candadito justo al lado de la medida
    const k = (fs * 0.85) / 24, x = text.length * fs * 0.29 + fs * 0.12;
    lock = `<g transform="translate(${f(p.x)} ${f(p.y)}) rotate(${f(ang)}) translate(${f(x)} ${f(-fs * 0.48)}) scale(${k})">
      <path class="lock-arc" stroke-width="3" d="M8 11V7.5a4 4 0 0 1 8 0V11"/><rect class="lock-body" x="5" y="11" width="14" height="10" rx="2"/></g>`;
  }
  return lock + `<text class="${cls}" x="${f(p.x)}" y="${f(p.y)}" font-size="${f(fs)}" stroke-width="${f(fs * 0.25)}"
    text-anchor="middle" dominant-baseline="central" transform="rotate(${f(ang)} ${f(p.x)} ${f(p.y)})">${text}</text>`;
}

/** Normal "hacia arriba" del texto según su orientación legible. */
function upNormal(A, B) {
  const u = norm(sub(B, A));
  let ang = Math.atan2(u.y, u.x);
  if (ang > Math.PI / 2 || ang <= -Math.PI / 2) ang += Math.PI;
  return { x: Math.sin(ang), y: -Math.cos(ang) };
}

/** Símbolo arquitectónico de una puerta, ventana o vano sobre su pared. */
function openingSvg(o, g, cls) {
  const [s, e] = span(o);
  const at = (along, off) => add(g.A, add(mul(g.u, along), mul(g.n, off)));
  const line = (c, p, q) => `<line class="${c}" x1="${f(p.x)}" y1="${f(p.y)}" x2="${f(q.x)}" y2="${f(q.y)}"/>`;
  const m = px(3.5), mid = (g.o1 + g.o2) / 2;
  let h = `<polygon class="op-gap ${cls}" points="${pts([at(s, g.o1 - m), at(e, g.o1 - m), at(e, g.o2 + m), at(s, g.o2 + m)])}"/>`;
  h += line('op-line', at(s, g.o1), at(s, g.o2)) + line('op-line', at(e, g.o1), at(e, g.o2));
  if (o.kind === 'win') {
    for (const off of [g.o1, mid, g.o2]) h += line('op-thin', at(s, off), at(e, off));
  } else if (o.kind === 'vano') {
    h += line('op-dash', at(s, mid), at(e, mid));
  } else {
    const face = o.side > 0 ? g.o2 : g.o1, w = e - s;
    const H = at(o.hinge === 'a' ? s : e, face), J = at(o.hinge === 'a' ? e : s, face);
    const T = add(H, mul(g.n, o.side * w));
    const sweep = cross(sub(T, H), sub(J, H)) > 0 ? 1 : 0;
    h += line('op-line', H, T);
    h += `<path class="op-thin" d="M${f(T.x)} ${f(T.y)}A${f(w)} ${f(w)} 0 0 ${sweep} ${f(J.x)} ${f(J.y)}"/>`;
  }
  return `<g class="${g.w.fixed ? 'fixed' : ''}">${h}</g>`;
}

/** ¿Se muestra la medida de este tramo? (por cada cara cortada y cada cara interior) */
function showRun(G, r, A, B, n) {
  if (!r.loose) return r.inner || r.cut;
  if (r.cut) return true;
  const otherCut = r.hs.some((h) => G.runOf.get(hkey(h.w.id, h.to)).cut);
  if (otherCut) return r.inner;
  const up = upNormal(A, B); // pared suelta sin cortes: una sola medida, arriba
  return up.x * n.x + up.y * n.y > 0;
}

export function render(ui = {}) {
  const G = rebuild();
  const fs = labelSize();
  let rooms = '', outline = '', fill = '', labels = '', overlay = '', openings = '';
  svgRoot.classList.toggle('lock-mode', ui.tool === 'lock');

  // Habitaciones: nombre arriba y área de piso al centro
  for (const { room, face } of roomFaces()) {
    if (ui.selectedRoom === room.id) rooms += `<polygon class="room-sel" points="${pts(face.clear)}"/>`;
    const c = roomCenter(face.clear);
    labels += `<text class="room-area" x="${f(c.x)}" y="${f(c.y)}" font-size="${f(fs)}" stroke-width="${f(fs * 0.3)}"
      text-anchor="middle" dominant-baseline="central">${fmtArea(face.floor)}</text>`;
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
    if (ui.selected?.includes(w.id)) cls += ' selected';
    outline += `<polygon class="wall-outline${w.fixed ? ' fixed' : ''}" points="${p}"/>`;
    fill += `<polygon class="${cls}" points="${p}"/>`;
  }

  // Largos: cada cara muestra lo suyo. Una pared cortada separa su medida solo por el lado del corte.
  const gap = fs * 0.8;
  for (const r of G.runs) {
    const A = doc.nodes[r.hs[0].from], B = doc.nodes[r.hs[r.hs.length - 1].to];
    const u = norm(sub(B, A)), n = { x: -u.y, y: u.x };
    if (!showRun(G, r, A, B, n)) continue;
    const off = Math.max(...r.hs.map((h) => (h.from === h.w.a ? G.geo[h.w.id].o2 : -G.geo[h.w.id].o1)));
    labels += textAt(add(A, mul(u, r.r0)), add(B, mul(u, -r.r1)), n, off + gap, fmtLen(r.len), 'wall-label' + (r.fixed ? ' fixed' : ''), fs, r.fixed);
  }

  // Puertas, ventanas y vanos (el que se está editando se ve con los cambios)
  for (const o0 of Object.values(doc.openings)) {
    const o = ui.editing?.id === o0.id ? ui.editing : o0;
    const g = G.geo[o.wall];
    if (g) openings += openingSvg(o, g, ui.eraseTarget === o.id ? 'erase-target' : ui.editing === o ? 'selected' : '');
  }
  if (ui.draft && G.geo[ui.draft.wall]) openings += openingSvg(ui.draft, G.geo[ui.draft.wall], 'draft');

  // Marcas de wincha
  for (const m of Object.values(doc.marks)) {
    const g = G.geo[m.wall];
    if (!g) continue;
    const P = markPoint(m), a = add(P, mul(g.n, g.o1 - px(9))), b = add(P, mul(g.n, g.o2 + px(9)));
    const off = m.side > 0 ? g.o2 : -g.o1;
    const tip = add(P, mul(g.u, m.dir * px(14)));
    overlay += `<g class="mark${ui.eraseTarget === m.id ? ' erase-target' : ''}">
      <path class="mark-line" d="M${f(a.x)} ${f(a.y)}L${f(b.x)} ${f(b.y)}M${f(P.x)} ${f(P.y)}L${f(tip.x)} ${f(tip.y)}"/>
      <circle class="mark-dot" cx="${f(P.x)}" cy="${f(P.y)}" r="${f(px(ui.preview?.snap?.includes(m.id) ? 13 : 5))}"/>
      ${textAt(add(P, mul(g.u, -0.5)), add(P, mul(g.u, 0.5)), mul(g.n, m.side), off + fs * 2, fmtLen(m.d), 'mark-label', fs)}</g>`;
  }
  // Esquinas: puntos de referencia fáciles de tocar. Los extremos libres se ven más grandes.
  if (ui.tool === 'wall' || ui.tool === 'half') {
    for (const n of Object.values(doc.nodes)) {
      const c = G.center[n.id] || n, free = degree(n.id) === 1, on = ui.preview?.snap?.includes(n.id);
      overlay += `<circle class="endpoint${on ? ' on' : ''}" cx="${f(c.x)}" cy="${f(c.y)}" r="${f(px(on ? 17 : free ? 11 : 8))}" stroke-width="${f(px(on ? 4 : free ? 3 : 2.5))}"/>`;
    }
  }

  // Esquina que queda fija al cambiar el largo de una pared
  if (ui.anchor && doc.nodes[ui.anchor]) {
    const c = G.center[ui.anchor] || doc.nodes[ui.anchor], k = px(22) / 24;
    overlay += `<circle class="anchor-dot" cx="${f(c.x)}" cy="${f(c.y)}" r="${f(px(17))}" stroke-width="${f(px(3))}"/>
      <g transform="translate(${f(c.x)} ${f(c.y)}) scale(${k}) translate(-12 -12.5)">
      <path class="lock-arc" stroke-width="3" d="M8 11V7.5a4 4 0 0 1 8 0V11"/><rect class="lock-body" x="5" y="11" width="14" height="10" rx="2"/></g>`;
  }

  const pv = ui.preview;
  if (pv?.tape) {
    const { from, to, label } = pv.tape;
    if (to) {
      overlay += `<line class="mark-line" x1="${f(from.x)}" y1="${f(from.y)}" x2="${f(to.x)}" y2="${f(to.y)}"/>`;
      overlay += `<circle class="mark-dot" cx="${f(to.x)}" cy="${f(to.y)}" r="${f(px(7))}"/>`;
      if (dist(from, to) > 1) overlay += textAt(from, to, upNormal(from, to), fs * 2, label, 'mark-label', fs);
    }
    overlay += `<circle class="mark-dot" cx="${f(from.x)}" cy="${f(from.y)}" r="${f(px(7))}"/>`;
  } else if (pv?.rect) {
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
  layerOpenings.innerHTML = openings;
  layerLabels.innerHTML = labels;
  layerOverlay.innerHTML = overlay;
}
