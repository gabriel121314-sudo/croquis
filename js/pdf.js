// Archivo PDF del croquis (dibujo vectorial, una hoja A4). Escribe el PDF directamente, sin
// bibliotecas externas, para que funcione sin internet.
import { view } from './view.js';
import { render } from './render.js';
import { summary } from './calc.js';
import { doc } from './model.js';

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
    curve(p0, p1, p2, p3, color, w, dash) { ops.push(`${pen(color, w, dash)} ${pt(p0)} m ${pt(p1)} ${pt(p2)} ${pt(p3)} c S`); },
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
    /** Dibuja con el origen en (x, y) y todo a escala z. */
    at(x, y, z, draw) {
      ops.push(`q ${num(z)} 0 0 ${num(z)} ${num(x)} ${num((height - y) - height * z)} cm`);
      draw();
      ops.push('Q');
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

const INK = '#1b1b1b', EXT = '#9cc3ea', CLOSET = '#f3c47e', LEAF = '#8a8a8a', ARC = '#a8a8a8';
const TEXT = { 'wall-label': ['F2', '#111111'], 'room-name': ['F2', '#111111'], 'room-area': ['F1', '#1f3a5f'], 'stair-label': ['F1', '#6a5132'], 'free-text': ['F2', '#6b3fa0'] };

function drawShape(page, s, map, scale) {
  const P = s.P.map(map), has = (c) => s.cls.includes(c);
  if (s.text) {
    const [font, color] = TEXT[s.cls[0]] || ['F1', '#111111'], size = s.fs * scale;
    return page.text(s.text, P[0].x, P[0].y, size, { font, color, align: 0.5, ang: s.ang, halo: size * 0.28, middle: true });
  }
  if (has('wall-outline')) return page.line(P, INK, 1.7, '', true);
  if (has('stair-outline')) return page.line(P, INK, 1.5, '', true);
  if (has('wall-fill')) {
    page.fill(P, has('ext') ? EXT : has('half') ? '#d4d4d4' : '#ffffff');
    if (has('alb') && !has('ext')) page.hatch(P, '#555555', 0.35, 4.5);
    return;
  }
  if (has('stair-fill') || has('op-gap')) return page.fill(P, '#ffffff');
  if (has('op-closet')) { page.fill(P, CLOSET); return page.line(P, '#8a5a14', 0.6, '', true); }
  if (has('closet-line')) return page.line(P, INK, 0.5);
  if (has('stair-step')) return page.line(P, '#b0b0b0', 0.4);
  if (s.arc !== undefined) {
    const [a, b] = P, C = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, k = s.arc ? 0.5 : -0.5;
    C.x -= (b.y - a.y) * k; C.y += (b.x - a.x) * k;
    const t = 0.5523, q = (p, o) => ({ x: p.x + (o.x - C.x) * t, y: p.y + (o.y - C.y) * t });
    return page.curve(a, q(a, b), q(b, a), b, ARC, 0.45, '1 2');
  }
  if (has('op-leaf')) return page.line(P, LEAF, 0.6);
  page.line(P, INK, has('op-line') ? 1 : 0.5, has('op-dash') ? '3 2' : '');
}

// ---------- Tablas e instructivo ----------
// Cada bloque es { w, h, draw(page, x, y) }; z achica todo si la hoja viene muy llena.
/** Parte un texto en líneas que caben en el ancho w. */
function wrap(s, size, font, w) {
  const out = [];
  let cur = '';
  for (let word of s.split(' ')) {
    if (cur && textWidth(`${cur} ${word}`, size, font) > w) { out.push(cur); cur = ''; }
    while (!cur && textWidth(word, size, font) > w && word.length > 1) {
      let n = word.length;
      while (n > 1 && textWidth(word.slice(0, n), size, font) > w) n--;
      out.push(word.slice(0, n));
      word = word.slice(n);
    }
    cur = cur ? `${cur} ${word}` : word;
  }
  return [...out, cur];
}

const COLS = [['Espacio', 92], ['Piso (m²)', 52], ['Paredes (m²)', 64], ['Guardapolvo (ml)', 82]];
const EXT_COLS = [['Exterior', 92], ['Techo (m²)', 62], ['Fachada (m²)', 72]];
const LINE = '#9aa4b1';

function tableBlock(title, list, z, cols = COLS) {
  const dec = (v) => v.toLocaleString('es-CL', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const round = (v, k) => Math.round((v / k) * 100 + 1e-4) / 100; // el total es la suma de lo que se lee
  const vals = list.map((r) => [round(r.floor, 1e4), round(r.walls, 1e4), round(r.skirting, 100)].slice(0, cols.length - 1));
  const rows = [
    cols.map((c) => c[0]),
    ...list.map((r, i) => [r.title, ...vals[i].map((v, k) => (r.loose && k !== 1 ? '' : dec(v)))]),
    ['Total', ...vals[0].map((_, k) => dec(vals.reduce((s, v) => s + v[k], 0)))],
  ].map((cells, i, all) => {
    const font = i === 0 || i === all.length - 1 ? 'F2' : 'F1';
    const name = wrap(cells[0], 8.5 * z, font, (cols[0][1] - 10) * z);
    return { cells, font, name, h: (name.length * 10 + 5) * z };
  });
  const w = cols.reduce((s, c) => s + c[1], 0) * z, head = title ? 16 * z : 0;
  return {
    w, h: head + rows.reduce((s, r) => s + r.h, 0),
    draw(page, x, y) {
      if (title) page.text(title, x, y + 10 * z, 11 * z, { font: 'F2', color: '#1f3a5f' });
      const top = y + head;
      let ry = top;
      const rule = (yy, t) => page.line([{ x, y: yy }, { x: x + w, y: yy }], LINE, t);
      rows.forEach((r, i) => {
        if (!i) page.fill([{ x, y: ry }, { x: x + w, y: ry }, { x: x + w, y: ry + r.h }, { x, y: ry + r.h }], '#e6ebf2');
        rule(ry, i === rows.length - 1 ? 1 : 0.4);
        r.name.forEach((s, k) => page.text(s, x + 5 * z, ry + (10.5 + 10 * k) * z, 8.5 * z, { font: r.font }));
        let cx = x + cols[0][1] * z;
        for (let k = 1; k < cols.length; k++) { cx += cols[k][1] * z; page.text(r.cells[k], cx - 5 * z, ry + 10.5 * z, 8.5 * z, { font: r.font, align: 1 }); }
        ry += r.h;
      });
      rule(ry, 0.4);
      let cx = x;
      for (const c of [0, ...cols.map((k) => k[1])]) { cx += c * z; page.line([{ x: cx, y: top }, { x: cx, y: ry }], LINE, 0.4); }
    },
  };
}

/** Instructivo: qué significa cada línea y cada dato. Solo lo que aparece en este croquis. */
function legendBlock(z, { tables, ext }) {
  const every = Object.values(doc.walls), closets = every.filter((w) => w.closet), walls = every.filter((w) => !w.ext && !w.closet), kinds = new Set(Object.values(doc.openings).map((o) => o.kind));
  const stairs = Object.keys(doc.stairs).length > 0, texts = Object.keys(doc.texts).length > 0;
  // Las muestras se dibujan en una caja de 40 x 12
  const R = (x0, y0, x1, y1) => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  const L = (p, x0, y0, x1, y1, t = 0.5, dash = '') => p.line([{ x: x0, y: y0 }, { x: x1, y: y1 }], INK, t, dash);
  const wall = (p, fill, hatch) => { const b = R(2, 3, 38, 9); p.fill(b, fill); if (hatch) p.hatch(b, '#555555', 0.35, 4); p.line(b, INK, 0.9, '', true); };
  const gap = (p) => { L(p, 2, 3, 10, 3, 0.9); L(p, 2, 9, 10, 9, 0.9); L(p, 30, 3, 38, 3, 0.9); L(p, 30, 9, 38, 9, 0.9); L(p, 10, 3, 10, 9, 0.9); L(p, 30, 3, 30, 9, 0.9); };
  const word = (s, font, color) => (p) => p.text(s, 20, 6, 7.5, { font, color, align: 0.5, middle: true });
  const items = [
    walls.some((w) => w.type !== 'albanileria') && [(p) => wall(p, '#ffffff'), 'Pared de tabique'],
    walls.some((w) => w.type === 'albanileria') && [(p) => wall(p, '#ffffff', true), 'Pared de albañilería (rayada)'],
    walls.some((w) => w.kind === 'half') && [(p) => wall(p, '#d4d4d4'), 'Pared a media altura (gris)'],
    every.some((w) => w.ext) && [(p) => wall(p, EXT), 'Pared exterior (fachada), medida por fuera'],
    kinds.has('door') && [(p) => {
      L(p, 4, 11, 14, 11, 0.9); L(p, 25, 11, 36, 11, 0.9); p.line([{ x: 14, y: 11 }, { x: 14, y: 0 }], LEAF, 0.6);
      p.curve({ x: 14, y: 0 }, { x: 20.1, y: 0 }, { x: 25, y: 4.9 }, { x: 25, y: 11 }, ARC, 0.45, '1 2');
    }, 'Puerta: el arco punteado muestra hacia dónde abre'],
    kinds.has('win') && [(p) => { gap(p); for (const y of [3, 6, 9]) L(p, 10, y, 30, y); }, 'Ventana'],
    kinds.has('vano') && [(p) => { gap(p); L(p, 10, 6, 30, 6, 0.6, '3 2'); }, 'Vano: paso abierto, sin puerta'],
    closets.length > 0 && [(p) => L(p, 2, 6, 38, 6), 'Línea de closet: no es una pared, no suma m² ni guardapolvo'],
    kinds.has('cdoor') && [(p) => { for (const b of [R(3, 2, 22, 6), R(18, 6, 37, 10)]) { p.fill(b, CLOSET); p.line(b, '#8a5a14', 0.6, '', true); } }, 'Puerta de closet: no suma m² ni guardapolvo. En el video se indica si se pinta o no'],
    stairs && [(p) => { p.line(R(4, 1, 36, 11), INK, 0.9, '', true); for (let x = 8; x < 36; x += 4) p.line([{ x, y: 1 }, { x, y: 11 }], '#b0b0b0', 0.4); }, 'Escalera: cada línea es un peldaño (referencial)'],
    tables && [word('10,50 m²', 'F1', '#1f3a5f'), 'Metros cuadrados de piso del espacio'],
    texts && [word('Texto', 'F2', '#6b3fa0'), 'Nota escrita a mano'],
    tables && [word('Paredes', 'F2', '#111111'), 'm² por dentro, ya descontadas puertas, ventanas, vanos y lo que tapa una escalera'],
    tables && [word('Guardap.', 'F2', '#111111'), 'Guardapolvo: metros lineales, sin contar puertas, vanos ni paredes que no llevan'],
    ext && [word('Techo', 'F2', '#111111'), 'm² vistos desde arriba, sin aleros ni pendiente'],
    ext && [word('Fachada', 'F2', '#111111'), 'm² de pared por fuera, ya descontadas puertas, ventanas y vanos'],
  ].filter(Boolean).map(([sample, text]) => ({ sample, lines: wrap(text, 7.5 * z, 'F1', 150 * z) }));
  const rowH = (it) => Math.max(15, it.lines.length * 9 + 6) * z;
  const w = 208 * z, h = 18 * z + items.reduce((s, it) => s + rowH(it), 0) + 3 * z;
  return {
    w, h,
    draw(page, x, y) {
      page.line([{ x, y }, { x: x + w, y }, { x: x + w, y: y + h }, { x, y: y + h }], LINE, 0.4, '', true);
      page.text('Cómo leer este croquis', x + 6 * z, y + 12 * z, 9 * z, { font: 'F2', color: '#1f3a5f' });
      let ry = y + 18 * z;
      for (const it of items) {
        const H = rowH(it);
        page.at(x + 5 * z, ry + H / 2 - 6 * z, z, () => it.sample(page));
        it.lines.forEach((s, k) => page.text(s, x + 52 * z, ry + H / 2 + (k - (it.lines.length - 1) / 2) * 9 * z + 2.7 * z, 7.5 * z));
        ry += H;
      }
    },
  };
}

// ---------- Hoja completa ----------
const A4 = [595.28, 841.89], MARGIN = 34, HEAD = 46, GAP = 16, MAX_SCALE = 1.1;

const column = (list) => ({
  w: Math.max(...list.map((b) => b.w)), h: list.reduce((s, b) => s + b.h + GAP, -GAP),
  draw(page, x, y) { for (const b of list) { b.draw(page, x, y); y += b.h + GAP; } },
});
const row = (list) => ({
  w: list.reduce((s, b) => s + b.w + GAP, -GAP), h: Math.max(...list.map((b) => b.h)),
  draw(page, x, y) { for (const b of list) { b.draw(page, x, y); x += b.w + GAP; } },
});

/** Formas de ordenar las tablas y el instructivo. */
function arrangements(z) {
  const all = summary(), rooms = all.filter((r) => !r.ext), ext = all.filter((r) => r.ext);
  const pair = (list, names, cols) => {
    const before = list.filter((r) => !r.after), after = list.filter((r) => r.after);
    return [before.length && tableBlock(after.length ? names[1] : names[0], before, z, cols), after.length && tableBlock(names[2], after, z, cols)];
  };
  const tables = [...pair(rooms, ['', 'Antes', 'Después'], COLS), ...pair(ext, ['', 'Exterior antes', 'Exterior después'], EXT_COLS)].filter(Boolean);
  const legend = legendBlock(z, { tables: rooms.length > 0, ext: ext.length > 0 });  if (!tables.length) return [legend];
  const out = [row([column(tables), legend]), column([...tables, legend])];
  if (tables.length > 1) out.push(row([...tables, legend]), row([tables[0], column([...tables.slice(1), legend])]));
  return out;
}

/** Crea el PDF. Devuelve sus bytes, o null si no hay nada dibujado. */
export function buildPdf(client, date) {
  const size = 8.5, cache = new Map();
  const at = (k) => {
    const key = k.toFixed(4);
    if (!cache.has(key)) { const list = shapes(k, size); cache.set(key, { k, list, b: list.length ? bounds(list, k) : null }); }
    return cache.get(key);
  };
  if (!at(1).b) return null;

  // Se prueba la hoja parada y acostada, con el resumen abajo o al lado, y queda el dibujo más grande
  let best = null;
  for (const z of [1, 0.85, 0.7, 0.55, 0.4]) {
    const tries = [];
    for (const info of arrangements(z)) {
      for (const [W0, H0] of [A4, [A4[1], A4[0]]]) {
        for (const side of [false, true]) {
          const W = W0 - 2 * MARGIN, H = H0 - 2 * MARGIN - HEAD;
          const w = side ? W - info.w - GAP : W, h = side ? H : H - info.h - GAP;
          if (info.w > W || info.h > H || w < 140 || h < 140) continue;
          const b = at(1).b; // tamaño aproximado, para probar primero lo que promete más
          tries.push({ info, W0, H0, side, w, h, guess: Math.min(MAX_SCALE, w / b.w, h / b.h) });
        }
      }
    }
    tries.sort((p, q) => q.guess - p.guess);
    for (const c of tries.slice(0, 3)) {
      // Las letras no crecen con la escala, por eso se ajusta en un par de vueltas
      let k = c.guess, d;
      for (let i = 0; i < 6; i++) {
        d = at(k);
        const fit = Math.min(c.w / (d.b.w * k), c.h / (d.b.h * k));
        if (fit >= 1) break;
        k *= fit * 0.99;
      }
      if (!best || d.k > best.k + 1e-3) best = { ...c, ...d };
    }
    if (best) break;
  }
  if (!best) return null;
  const { W0, H0, side, w, k, list, b, info } = best;
  const page = makePage(W0, H0);
  page.text(client, MARGIN, MARGIN + 14, 17, { font: 'F2' });
  page.text(date, W0 - MARGIN, MARGIN + 14, 11, { align: 1, color: '#444444' });
  page.line([{ x: MARGIN, y: MARGIN + 24 }, { x: W0 - MARGIN, y: MARGIN + 24 }], '#1f3a5f', 1);

  // Dibujo y resumen quedan juntos y centrados en la hoja
  const block = side ? b.w * k + GAP + info.w : 0;
  const left = side ? (W0 - block) / 2 : MARGIN + (w - b.w * k) / 2, top = MARGIN + HEAD;
  const map = (p) => ({ x: left + (p.x - b.x0) * k, y: top + (p.y - b.y0) * k });
  for (const s of list) drawShape(page, s, map, k);
  if (side) info.draw(page, left + b.w * k + GAP, top);
  else info.draw(page, (W0 - info.w) / 2, top + b.h * k + GAP);
  return assemble(page, `${client} ${date}`);
}