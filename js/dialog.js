// Diálogo de medidas con teclado numérico propio (botones grandes, sin teclado del sistema).
import { ICONS } from './icons.js';
import { parseNum } from './format.js';

const el = document.getElementById('dialog');
let current = null;

export const isDialogOpen = () => current !== null;

/**
 * cfg = {
 *   title, note?, wide?, okLabel?,
 *   fields: [{ key, label, unit, value?, min, max, chips?: number[], group?: string }],
 *   segments?: [{ key, label?, value, choices: [{ value, label, icon? }], show?(vals) }],
 *   info?(vals) -> html,
 *   valid?(vals) -> si se puede aceptar,
 *   onChange?(vals, api), onOk(vals), onCancel?(), onClose?() (siempre, antes de las otras dos)
 * }
 * Un campo con show(vals) solo aparece (y se exige) cuando da verdadero.
 * vals: { <campo>: número, <segmento>: valor, touched: Set de claves cambiadas por el usuario }
 * api.setField(key, value): cambia un campo sin marcarlo como tocado.
 */
export function openMeasureDialog(cfg) {
  closeDialog(false);
  const segments = cfg.segments || [];
  const st = { values: {}, fresh: {}, seg: {}, touched: new Set(), active: cfg.fields[0]?.key };
  for (const f of cfg.fields) {
    st.values[f.key] = f.value != null ? String(f.value).replace('.', ',') : '';
    st.fresh[f.key] = true;
  }
  for (const s of segments) st.seg[s.key] = s.value;
  current = { cfg, st };

  const vals = () => {
    const o = { touched: new Set(st.touched) };
    for (const f of cfg.fields) o[f.key] = parseNum(st.values[f.key]);
    Object.assign(o, st.seg);
    return o;
  };
  const fieldValid = (f) => {
    if (f.show && !f.show(vals())) return true;
    const v = parseNum(st.values[f.key]);
    return Number.isFinite(v) && v >= f.min && v <= f.max;
  };
  const allValid = () => cfg.fields.every(fieldValid) && (!cfg.valid || cfg.valid(vals()));
  const api = {
    focus(key) { st.active = key; st.fresh[key] = true; },
    setField(key, value) {
      st.values[key] = value != null ? String(Math.round(value * 10) / 10).replace('.', ',') : '';
      st.fresh[key] = true;
    },
  };

  function fieldsHtml() {
    let h = '';
    let lastGroup = null;
    for (const f of cfg.fields) {
      if (f.show && !f.show(vals())) continue;
      if (f.group && f.group !== lastGroup) { h += `<div class="group">${f.group}</div>`; lastGroup = f.group; }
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
    for (const s of segments) {
      if (s.show && !s.show(vals())) continue;
      if (s.label) h += `<div class="seg-label">${s.label}</div>`;
      h += `<div class="row">${s.choices
        .map((c) => `<button class="seg ${st.seg[s.key] === c.value ? 'on' : ''}" data-seg="${s.key}" data-val="${c.value}">${c.icon || ''}${c.label}</button>`)
        .join('')}</div>`;
    }
    if (cfg.info) h += `<div class="info">${cfg.info(vals())}</div>`;
    return h;
  }

  function padHtml() {
    return `<div class="keypad">
      ${[7, 8, 9, 4, 5, 6, 1, 2, 3].map((k) => `<button class="key" data-key="${k}">${k}</button>`).join('')}
      <button class="key" data-key=",">,</button>
      <button class="key" data-key="0">0</button>
      <button class="key" data-key="back" aria-label="Borrar">${ICONS.backspace}</button>
    </div>
    <div class="row">
      <button class="btn cancel" data-act="cancel">Cancelar</button>
      <button class="btn ok" data-act="ok" ${allValid() ? '' : 'disabled'}>${cfg.okLabel || 'OK'}</button>
    </div>`;
  }

  function draw() {
    let h = `<h2>${cfg.title}</h2>`;
    if (cfg.note) h += `<p class="note">${cfg.note}</p>`;
    if (cfg.wide) h += `<div class="dlg-cols"><div class="dlg-fields">${fieldsHtml()}</div><div class="dlg-pad">${padHtml()}</div></div>`;
    else h += fieldsHtml() + padHtml();
    const scroll = el.scrollTop;
    el.innerHTML = h;
    el.scrollTop = scroll;
  }

  function changed() {
    cfg.onChange?.(vals(), api);
    draw();
  }

  function press(k) {
    const key = st.active;
    if (!key) return;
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
    st.touched.add(key);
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
      st.values[key] = val; st.fresh[key] = true; st.touched.add(key);
      return changed();
    }
    if (t.dataset.seg) { st.seg[t.dataset.seg] = t.dataset.val; st.touched.add(t.dataset.seg); return changed(); }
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
  el.classList.toggle('wide', !!cfg.wide);
  el.hidden = false;
  el.scrollTop = 0;
  cfg.onChange?.(vals(), api);
  draw();
}

/**
 * Diálogo de texto (usa el teclado del sistema).
 * cfg = { title, note?, value?, chips?: string[], okLabel?, onOk(text), onCancel?(), onDelete?(),
 *   extra?: { label, onClick(text) } (segundo botón para aceptar) }
 */
export function openTextDialog(cfg) {
  closeDialog(false);
  current = { cfg, st: {} };
  const chips = cfg.chips || [];
  el.classList.remove('wide');
  el.innerHTML = `<h2>${cfg.title}</h2>
    ${cfg.note ? `<p class="note">${cfg.note}</p>` : ''}
    <input id="dlg-text" class="text-input" type="text" autocomplete="off" enterkeyhint="done" maxlength="60">
    ${chips.length ? `<div class="chips-wrap">${chips.map((c) => `<button class="chip" data-chip="${c}">${c}</button>`).join('')}</div>` : ''}
    <div class="row">
      <button class="btn cancel" data-act="cancel">${cfg.cancelLabel || 'Cancelar'}</button>
      <button class="btn ok" data-act="ok">${cfg.okLabel || 'OK'}</button>
    </div>
    ${cfg.extra ? `<button class="btn cancel" data-act="extra">${cfg.extra.label}</button>` : ''}
    ${cfg.onDelete ? '<button class="btn danger" data-act="delete">Borrar texto</button>' : ''}`;
  const input = el.querySelector('#dlg-text');
  input.value = cfg.value || '';

  const ok = () => {
    const text = input.value.trim();
    closeDialog(false);
    cfg.onOk(text);
  };
  function onClick(e) {
    const t = e.target.closest('button');
    if (!t) return;
    if (t.dataset.chip) { input.value = t.dataset.chip; input.focus(); return; }
    if (t.dataset.act === 'ok') return ok();
    if (t.dataset.act === 'cancel') return closeDialog(true);
    if (t.dataset.act === 'extra') { const text = input.value.trim(); closeDialog(false); return cfg.extra.onClick(text); }
    if (t.dataset.act === 'delete') { closeDialog(false); cfg.onDelete(); }
  }
  function onKey(e) {
    if (e.key === 'Enter') { e.preventDefault(); ok(); }
    else if (e.key === 'Escape') closeDialog(true);
  }
  current.cleanup = () => {
    el.removeEventListener('click', onClick);
    input.removeEventListener('keydown', onKey);
  };
  el.addEventListener('click', onClick);
  input.addEventListener('keydown', onKey);
  el.hidden = false;
  setTimeout(() => { input.focus(); input.select(); }, 50);
}

/**
 * Lista de croquis guardados.
 * cfg = { title, items: [{ id, name, date, current }], onNew(), onOpen(id), onRename(id), onDelete(id) }
 */
export function openListDialog(cfg) {
  closeDialog(false);
  current = { cfg, st: {} };
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  el.classList.remove('wide');
  el.innerHTML = `<h2>${cfg.title}</h2>
    <div class="row"><button class="btn ok" data-act="new">Lienzo nuevo</button></div>
    ${cfg.items.length ? '' : '<p class="note">Todavía no hay croquis guardados.</p>'}
    <div class="sk-list">${cfg.items.map((s) => `<div class="sk ${s.current ? 'current' : ''}" data-id="${esc(s.id)}">
      <div><b>${esc(s.name)}</b><br><small>${esc(s.date)}${s.current ? ' · abierto ahora' : ''}</small></div>
      <div class="row">${s.current ? '' : '<button class="chip" data-act="open">Abrir</button>'}
        <button class="chip" data-act="rename">Renombrar</button><button class="chip" data-act="delete">Borrar</button></div>
    </div>`).join('')}</div>
    <div class="row"><button class="btn cancel" data-act="cancel">Cerrar</button></div>`;
  function onClick(e) {
    const t = e.target.closest('button');
    if (!t) return;
    const id = t.closest('.sk')?.dataset.id, act = t.dataset.act;
    if (act === 'cancel') return closeDialog(true);
    if (act === 'delete' && !t.classList.contains('sure')) { t.classList.add('sure'); t.textContent = '¿Seguro?'; return; }
    closeDialog(false);
    ({ new: cfg.onNew, open: cfg.onOpen, rename: cfg.onRename, delete: cfg.onDelete })[act](id);
  }
  current.cleanup = () => el.removeEventListener('click', onClick);
  el.addEventListener('click', onClick);
  el.hidden = false;
  el.scrollTop = 0;
}

export function closeDialog(cancelled) {
  if (!current) return;
  const c = current;
  current = null;
  c.cleanup?.();
  el.hidden = true;
  el.innerHTML = '';
  c.cfg.onClose?.();
  if (cancelled) c.cfg.onCancel?.();
}
