// Vista: zoom y desplazamiento de la hoja. s = píxeles por centímetro.
import { clamp } from './geom.js';

const world = document.getElementById('world');
const svg = document.getElementById('canvas');

export const view = { tx: 0, ty: 0, s: 1.5 };
const MIN_S = 0.05, MAX_S = 25;

export function applyView() {
  world.setAttribute('transform', `translate(${view.tx} ${view.ty}) scale(${view.s})`);
}

export function toWorld(p) {
  return { x: (p.x - view.tx) / view.s, y: (p.y - view.ty) / view.s };
}

/** Coordenadas de pantalla de un evento, relativas al lienzo. */
export function screenPoint(e) {
  const r = svg.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

export function setScaleAround(screenPt, worldPt, s) {
  view.s = clamp(s, MIN_S, MAX_S);
  view.tx = screenPt.x - worldPt.x * view.s;
  view.ty = screenPt.y - worldPt.y * view.s;
}

export function zoomAt(screenPt, factor) {
  const w = toWorld(screenPt);
  setScaleAround(screenPt, w, view.s * factor);
}

/** Encuadra todos los puntos dados en la pantalla. */
export function fitTo(points, leftInset = 0) {
  const W = svg.clientWidth, H = svg.clientHeight;
  const availW = W - leftInset;
  if (!points.length) {
    view.s = 1.5;
    view.tx = leftInset + availW / 2;
    view.ty = H / 2;
    return;
  }
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const p of points) {
    x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y);
  }
  const pad = 60, top = 90, bottom = 100; // espacio para la barra superior y el mensaje de ayuda
  const bw = Math.max(x1 - x0, 50), bh = Math.max(y1 - y0, 50);
  const availH = H - top - bottom;
  view.s = clamp(Math.min((availW - 2 * pad) / bw, availH / bh), MIN_S, 4);
  view.tx = leftInset + availW / 2 - ((x0 + x1) / 2) * view.s;
  view.ty = top + availH / 2 - ((y0 + y1) / 2) * view.s;
}
