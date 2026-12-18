// Archivo PDF del croquis (dibujo vectorial, una hoja A4). Escribe el PDF directamente, sin
// bibliotecas externas, para que funcione sin internet.
import { view } from './view.js';
import { render } from './render.js';
import { summary } from './calc.js';

// ---------- Letras Helvetica (vienen incluidas en todo lector de PDF) ----------
const W = (s) => s.split(' ').map(Number); // anchos de los caracteres 32 a 126, en milésimas
const WIDTHS = {
  F1: W('278 278 355 556 556 889 667 191 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 278 278 584 584 584 556 1015 667 667 722 722 667 611 778 722 278 500 667 556 833 722 778 667 778 722 667 611 722 667 944 667 667 611 278 278 278 469 556 333 556 556 500 556 556 278 556 556 222 222 500 222 833 556 556 556 556 333 500 278 556 500 722 500 500 500 334 260 334 584'),
  F2: W('278 333 474 556 556 889 722 238 333 333 389 584 278 333 278 278 556 556 556 556 556 556 556 556 556 556 333 333 584 584 584 611 975 722 722 722 722 667 611 778 722 278 556 722 611 833 722 778 667 778 722 667 611 722 667 944 667 667 611 333 278 333 584 556 333 556 611 556 611 556 333 611 611 278 278 556 278 889 611 611 611 611 389 556 333 611 556 778 556 556 500 389 280 389 584'),
};
const charWidth = (c, font) => {
  if (c === '²') return 333;
  if (c === '—') return 1000;
  if (c === '°') return 400;
  return WIDTHS[font][c.normalize('NFD').charCodeAt(0) - 32] ?? 556;
};
const textWidth = (s, size, font) => [...s].reduce((t, c) => t + charWidth(c, font), 0) * size / 1000;
const SPECIAL = { '—': 0x97, '–': 0x96, '‘': 0x91, '’': 0x92, '“': 0x93, '”': 0x94, '•': 0x95, '…': 0x85, '€': 0x80 };
const encode = (s) => [...s].map((c) => {
  const k = SPECIAL[c] ?? c.codePointAt(0);
  const ch = k > 255 || k < 32 ? '?' : String.fromCharCode(k);
  return '()\\'.includes(ch) ? '\\' + ch : ch;
}).join('');

const num = (v) => String(Math.round(v * 1000) / 1000);
const rgb = (hex) => [1, 3, 5].map((i) => num(parseInt(hex.slice(i, i + 2), 16) / 255)).join(' ');

/** Hoja: las coordenadas se dan en puntos desde arriba a la izquierda. */
function makePage(width, height) {
  const ops = [];
  const pt = (p) => `${num(p.x)} ${num(height - p.y)}`;
  const path = (P, close) => P.map((p, i) => pt(p) + (i ? ' l' : ' m')).join(' ') + (close ? ' h' : '');
  const pen = (color, w, dash) => `${rgb(color)} RG ${num(w)} w [${dash || ''}] 0 d`;
  return {
    width, height,
    line(P, color, w, dash, close) { ops.push(`${pen(color, w, dash)} ${path(P, close)} S`); },
    fill(P, color) { ops.push(`${rgb(color)} rg ${path(P, true)} f`); },
    curve(p0, p1, p2, p3, color, w) { ops.push(`${pen(color, w)} ${pt(p0)} m ${pt(p1)} ${pt(p2)} ${pt(p3)} c S`); },
    /** Rayado a 45° dentro de un polígono. */
    hatch(P, color, w, step) {
      const xs = P.map((p) => p.x), ys = P.map((p) => p.y);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), h = y1 - y0;
      let s = '';
      for (let c = Math.ceil((x0 + y0) / step) * step; c < x1 + y1; c += step) s += ` ${pt({ x: c - y0, y: y0 })} m ${pt({ x: c - y0 - h, y: y1 })} l`;
      if (s) ops.push(`q ${path(P, true)} W n ${pen(color, w)}${s} S Q`);
    },
    /** align: 0 = empieza en x, 0.5 = centrado, 1 = termina en x. ang en grados (horario). y = línea base. */
    text(s, x, y, size, { font = 'F1', color = '#111111', align = 0, ang = 0, halo = 0, middle = false } = {}) {
      const a = (-ang * Math.PI) / 180, c = Math.cos(a), sn = Math.sin(a);
      const dx = -textWidth(s, size, font) * align, dy = middle ? -size * 0.35 : 0;
      const tx = x + dx * c - dy * sn, ty = height - y + dx * sn + dy * c;
      const at = `/${font} ${num(size)} Tf ${num(c)} ${num(sn)} ${num(-sn)} ${num(c)} ${num(tx)} ${num(ty)} Tm (${encode(s)}) Tj`;
      if (halo) ops.push(`BT 1 Tr 1 j ${pen('#ffffff', halo)} ${at} ET`);
      ops.push(`BT 0 Tr ${rgb(color)} rg ${at} ET`);
    },
    content: () => ops.join('\n'),
  };
}

/** Arma el archivo (texto de un byte por carácter). */
function assemble(page, title) {
  const body = page.content();
  const objs = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${num(page.width)} ${num(page.height)}] /Contents 4 0 R /Resources << /Font << /F1 5 0 R /F2 6 0 R >> >> >>`,
    `<< /Length ${body.length} >>\nstream\n${body}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    `<< /Title (${encode(title)}) /Producer (Croquis) >>`,
  ];
  let out = '%PDF-1.4\n%\xe2\xe3\xcf\xd3\n';
  const at = objs.map((o, i) => { const p = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return p; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((p) => String(p).padStart(10, '0') + ' 00000 n \n').join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R /Info 7 0 R >>\nstartxref\n${xref}\n%%EOF`;
  return Uint8Array.from(out, (c) => c.charCodeAt(0));
}

// ---------- Dibujo: traduce las figuras del croquis a la hoja ----------
/** Figuras del croquis a una escala (puntos por cm), con letras de `size` puntos. */
function shapes(scale, size) {
  const s0 = view.s;
  view.s = scale / 0.75;
  let out;
  try { out = render({ file: { fs: size / scale } }); } finally { view.s = s0; }
  const svg = ['rooms', 'outline', 'fill', 'openings', 'labels'].map((k) => out[k]).join('');
  const dom = new DOMParser().parseFromString(`<svg xmlns="http://www.w3.org/2000/svg">${svg}</svg>`, 'image/svg+xml');
  return [...dom.querySelectorAll('polygon,rect,line,path,text')].map((e) => {
    const n = (k) => Number(e.getAttribute(k)), cls = (e.getAttribute('class') || '').split(' ');
    if (e.tagName === 'text') {
      const ang = /rotate\(([-\d.]+)/.exec(e.getAttribute('transform') || '');
      return { text: e.textContent, cls, P: [{ x: n('x'), y: n('y') }], fs: n('font-size'), ang: ang ? Number(ang[1]) : 0 };
    }
    if (e.tagName === 'polygon') return { cls, close: true, P: e.getAttribute('points').split(' ').map((q) => { const [x, y] = q.split(',').map(Number); return { x, y }; }) };
    if (e.tagName === 'rect') { const x = n('x'), y = n('y'), w = n('width'), h = n('height'); return { cls, close: true, P: [{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }] }; }
    if (e.tagName === 'line') return { cls, P: [{ x: n('x1'), y: n('y1') }, { x: n('x2'), y: n('y2') }] };
    const m = e.getAttribute('d').match(/-?[\d.]+/g).map(Number); // arco de puerta: M x y A r r 0 0 s x y
    return { cls, arc: m[6], P: [{ x: m[0], y: m[1] }, { x: m[7], y: m[8] }] };
  });
}

function bounds(list, scale) {
  const b = { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity };
  for (const s of list) {
    const r = s.text ? Math.max(textWidth(s.text, s.fs, 'F2') / 2, s.fs) : 2 / scale;
    for (const p of s.P) {
      const rx = s.text && Math.abs(s.ang) > 45 ? s.fs : r, ry = s.text && Math.abs(s.ang) <= 45 ? s.fs : r;
      b.x0 = Math.min(b.x0, p.x - rx); b.x1 = Math.max(b.x1, p.x + rx);
      b.y0 = Math.min(b.y0, p.y - ry); b.y1 = Math.max(b.y1, p.y + ry);
    }
  }
  return { ...b, w: b.x1 - b.x0, h: b.y1 - b.y0 };
}

const INK = '#1b1b1b';
const TEXT = { 'wall-label': ['F2', '#111111'], 'room-name': ['F2', '#111111'], 'stair-label': ['F1', '#6a5132'], 'free-text': ['F2', '#6b3fa0'] };

function drawShape(page, s, map, scale) {
  const P = s.P.map(map), has = (c) => s.cls.includes(c);
  if (s.text) {
    const [font, color] = TEXT[s.cls[0]] || ['F1', '#111111'], size = s.fs * scale;
    return page.text(s.text, P[0].x, P[0].y, size, { font, color, align: 0.5, ang: s.ang, halo: size * 0.28, middle: true });
  }
  if (has('wall-outline')) return page.line(P, INK, 1.7, '', true);
  if (has('stair-outline')) return page.line(P, INK, 1.5, '', true);
  if (has('wall-fill')) {
    page.fill(P, has('half') ? '#d4d4d4' : '#ffffff');
    if (has('alb')) page.hatch(P, '#555555', 0.35, 4.5);
    return;
  }
  if (has('stair-fill') || has('op-gap')) return page.fill(P, '#ffffff');
  if (has('stair-step')) return page.line(P, '#b0b0b0', 0.4);
  if (s.arc !== undefined) {
    const [a, b] = P, C = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, k = s.arc ? 0.5 : -0.5;
    C.x -= (b.y - a.y) * k; C.y += (b.x - a.x) * k;
    const t = 0.5523, q = (p, o) => ({ x: p.x + (o.x - C.x) * t, y: p.y + (o.y - C.y) * t });
    return page.curve(a, q(a, b), q(b, a), b, INK, 0.5);
  }
  page.line(P, INK, has('op-line') ? 1 : 0.5, has('op-dash') ? '3 2' : '');
}

// ---------- Tabla resumen ----------
const COLS = [['Espacio', 92], ['Piso (m²)', 52], ['Paredes (m²)', 64], ['Guardapolvo (ml)', 82]];
const ROW = 15, TABLE_W = COLS.reduce((s, c) => s + c[1], 0);

function tableRows() {
  const dec = (v) => v.toLocaleString('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const list = summary();
  if (!list.length) return [];
  const round = (v, k) => Math.round((v / k) * 100) / 100; // el total es la suma de lo que se lee
  const vals = list.map((r) => [round(r.floor, 1e4), round(r.walls, 1e4), round(r.skirting, 100)]);
  const rows = list.map((r, i) => [r.name || '—', ...vals[i].map(dec)]);
  rows.push(['Total', ...[0, 1, 2].map((k) => dec(vals.reduce((s, v) => s + v[k], 0)))]);
  return rows;
}

function drawTable(page, rows, x, y) {
  const H = ROW * (rows.length + 1);
  const put = (cells, i, font) => {
    let cx = x;
    cells.forEach((c, k) => {
      const w = COLS[k][1];
      let s = c;
      while (k === 0 && s.length > 1 && textWidth(s, 8.5, font) > w - 10) s = s.replace(/…$/, '').slice(0, -1) + '…';
      page.text(s, k ? cx + w - 5 : cx + 5, y + ROW * i + 10.5, 8.5, { font, align: k ? 1 : 0 });
      cx += w;
    });
  };
  page.fill([{ x, y }, { x: x + TABLE_W, y }, { x: x + TABLE_W, y: y + ROW }, { x, y: y + ROW }], '#e6ebf2');
  put(COLS.map((c) => c[0]), 0, 'F2');
  rows.forEach((r, i) => put(r, i + 1, i === rows.length - 1 ? 'F2' : 'F1'));
  for (let i = 0; i <= rows.length + 1; i++) page.line([{ x, y: y + ROW * i }, { x: x + TABLE_W, y: y + ROW * i }], '#9aa4b1', i === rows.length ? 1 : 0.4);
  let cx = x;
  for (const w of [0, ...COLS.map((c) => c[1])]) { cx += w; page.line([{ x: cx, y }, { x: cx, y: y + H }], '#9aa4b1', 0.4); }
}

// ---------- Hoja completa ----------
const A4 = [595.28, 841.89], MARGIN = 34, HEAD = 46, GAP = 16, MAX_SCALE = 1.1;

/** Crea el PDF. Devuelve sus bytes, o null si no hay nada dibujado. */
export function buildPdf(client, date) {
  const first = shapes(1, 9);
  if (!first.length) return null;
  const rows = tableRows(), tableH = rows.length ? ROW * (rows.length + 1) : 0;
  const size = 8.5;

  // Se prueba la hoja parada y acostada, con la tabla abajo o al lado, y queda la más grande
  let best = null;
  for (const [W0, H0] of [A4, [A4[1], A4[0]]]) {
    for (const side of rows.length ? [false, true] : [false]) {
      const w = W0 - 2 * MARGIN - (side ? TABLE_W + GAP : 0);
      const h = H0 - 2 * MARGIN - HEAD - (rows.length && !side ? tableH + GAP : 0);
      if (w < 60 || h < 60 || tableH > H0 - 2 * MARGIN - HEAD) continue;
      // Las letras no crecen con la escala, por eso se ajusta en un par de vueltas
      let k = MAX_SCALE, list, b;
      for (let i = 0; i < 6; i++) {
        list = shapes(k, size);
        b = bounds(list, k);
        const fit = Math.min(w / (b.w * k), h / (b.h * k));
        if (fit >= 1) break;
        k *= fit * 0.995;
      }
      if (!best || k > best.k + 1e-3) best = { W0, H0, side, w, h, k, list, b };
    }
  }
  if (!best) return null;
  const { W0, H0, side, w, k, list, b } = best;
  const page = makePage(W0, H0);
  page.text(client, MARGIN, MARGIN + 14, 17, { font: 'F2' });
  page.text(date, W0 - MARGIN, MARGIN + 14, 11, { align: 1, color: '#444444' });
  page.line([{ x: MARGIN, y: MARGIN + 24 }, { x: W0 - MARGIN, y: MARGIN + 24 }], '#1f3a5f', 1);

  // Dibujo y tabla quedan juntos y centrados en la hoja
  const block = side ? b.w * k + GAP + TABLE_W : 0;
  const left = side ? (W0 - block) / 2 : MARGIN + (w - b.w * k) / 2, top = MARGIN + HEAD;
  const map = (p) => ({ x: left + (p.x - b.x0) * k, y: top + (p.y - b.y0) * k });
  for (const s of list) drawShape(page, s, map, k);
  if (rows.length) {
    if (side) drawTable(page, rows, left + b.w * k + GAP, top);
    else drawTable(page, rows, (W0 - TABLE_W) / 2, top + b.h * k + GAP);
  }
  return assemble(page, `${client} ${date}`);
}
