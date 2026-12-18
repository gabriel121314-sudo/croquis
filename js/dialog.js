// Diálogo de medidas con teclado numérico propio (botones grandes, sin teclado del sistema).
import { ICONS } from './icons.js';
import { parseNum } from './format.js';

const el = document.getElementById('dialog');
let current = null;

export const isDialogOpen = () => current !== null;

/**
 * cfg = {
 *   title, note?,
 *   fields: [{ key, label, unit, value?, min, max, chips?: number[] }],
 *   side?: 'left'|'right'   (muestra el selector de giro),
 *   onChange?(vals), onOk(vals), onCancel?()
 * }
 */
export function openMeasureDialog(cfg) {
  closeDialog(false);
  const st = { values: {}, fresh: {}, active: cfg.fields[0].key, side: cfg.side };
  for (const f of cfg.fields) {
    st.values[f.key] = f.value != null ? String(f.value).replace('.', ',') : '';
    st.fresh[f.key] = true;
  }
  current = { cfg, st };

  const vals = () => {
    const o = { side: st.side };
    for (const f of cfg.fields) o[f.key] = parseNum(st.values[f.key]);
    return o;
  };
  const fieldValid = (f) => {
    const v = parseNum(st.values[f.key]);
    return Number.isFinite(v) && v >= f.min && v <= f.max;
  };
  const allValid = () => cfg.fields.every(fieldValid);

  function draw() {
    let h = `<h2>${cfg.title}</h2>`;
    if (cfg.note) h += `<p class="note">${cfg.note}</p>`;
    for (const f of cfg.fields) {
      const v = st.values[f.key];
      const cls = ['field'];
      if (st.active === f.key) cls.push('active');
      if (v !== '' && !fieldValid(f)) cls.push('invalid');
      h += `<div class="${cls.join(' ')}" data-field="${f.key}">
        <span class="lbl">${f.label}</span>
        <span><span class="val ${v === '' ? 'empty' : ''}">${v === '' ? '—' : v}</span> <span class="unit">${f.unit}</span></span>
      </div>`;
      if (f.chips) {
        h += `<div class="row">${f.chips
          .map((c) => `<button class="chip ${parseNum(v) === c ? 'on' : ''}" data-chip="${f.key}:${c}">${c}${f.unit === '°' ? '°' : ''}</button>`)
          .join('')}</div>`;
      }
    }
    if (st.side) {
      h += `<div class="row">
        <button class="seg ${st.side === 'left' ? 'on' : ''}" data-side="left">${ICONS.turnLeft} Izquierda</button>
        <button class="seg ${st.side === 'right' ? 'on' : ''}" data-side="right">Derecha ${ICONS.turnRight}</button>
      </div>`;
    }
    h += `<div class="keypad">
      ${[7, 8, 9, 4, 5, 6, 1, 2, 3].map((k) => `<button class="key" data-key="${k}">${k}</button>`).join('')}
      <button class="key" data-key=",">,</button>
      <button class="key" data-key="0">0</button>
      <button class="key" data-key="back" aria-label="Borrar">${ICONS.backspace.replace('<svg', '<svg width="30" height="30"')}</button>
    </div>
    <div class="row">
      <button class="btn cancel" data-act="cancel">Cancelar</button>
      <button class="btn ok" data-act="ok" ${allValid() ? '' : 'disabled'}>OK</button>
    </div>`;
    el.innerHTML = h;
  }

  function changed() {
    draw();
    cfg.onChange?.(vals());
  }

  function press(k) {
    const key = st.active;
    let v = st.values[key];
    if (k === 'back') {
      st.fresh[key] = false;
      v = v.slice(0, -1);
    } else {
      if (st.fresh[key]) { v = ''; st.fresh[key] = false; }
      if (k === ',') { if (v.includes(',')) return; if (v === '') v = '0'; }
      if (v.replace(',', '').length >= 7) return;
      if (v === '0' && k !== ',') v = '';
      v += k;
    }
    st.values[key] = v;
    changed();
  }

  function ok() {
    if (!allValid()) return;
    const v = vals();
    closeDialog(false);
    cfg.onOk(v);
  }

  function onClick(e) {
    const t = e.target.closest('button, .field');
    if (!t) return;
    if (t.dataset.field) { st.active = t.dataset.field; st.fresh[st.active] = true; draw(); return; }
    if (t.dataset.key) return press(t.dataset.key);
    if (t.dataset.chip) {
      const [key, val] = t.dataset.chip.split(':');
      st.values[key] = val; st.fresh[key] = true;
      return changed();
    }
    if (t.dataset.side) { st.side = t.dataset.side; return changed(); }
    if (t.dataset.act === 'ok') return ok();
    if (t.dataset.act === 'cancel') return closeDialog(true);
  }

  function onKey(e) {
    if (/^[0-9]$/.test(e.key)) press(e.key);
    else if (e.key === ',' || e.key === '.') press(',');
    else if (e.key === 'Backspace') press('back');
    else if (e.key === 'Enter') ok();
    else if (e.key === 'Escape') closeDialog(true);
    else return;
    e.preventDefault();
  }

  current.cleanup = () => {
    el.removeEventListener('click', onClick);
    window.removeEventListener('keydown', onKey);
  };
  el.addEventListener('click', onClick);
  window.addEventListener('keydown', onKey);
  el.hidden = false;
  draw();
  cfg.onChange?.(vals());
}

export function closeDialog(cancelled) {
  if (!current) return;
  const c = current;
  current = null;
  c.cleanup?.();
  el.hidden = true;
  el.innerHTML = '';
  if (cancelled) c.cfg.onCancel?.();
}
