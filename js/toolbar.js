// Barra de herramientas (izquierda, ocultable) y barra de acciones (arriba a la derecha).
import { ICONS } from './icons.js';
import { prefs, savePrefs } from './settings.js';

const bar = document.getElementById('toolbar');
const top = document.getElementById('topbar');
const toggle = document.getElementById('toolbar-toggle');

function fill(container, items, onTool, buttons) {
  container.innerHTML = '';
  for (const it of items) {
    if (it.sep) {
      const s = document.createElement('div');
      s.className = 'sep';
      container.appendChild(s);
      continue;
    }
    const b = document.createElement('button');
    b.className = 'tool-btn';
    b.dataset.id = it.id;
    b.innerHTML = `${ICONS[it.icon] || ''}<span>${it.label}</span>`;
    b.addEventListener('click', () => {
      if (it.kind === 'tool') onTool(it.id);
      else it.onClick?.();
    });
    container.appendChild(b);
    buttons[it.id] = b;
  }
}

/** Crea ambas barras. Devuelve los botones por id. */
export function buildToolbar({ left, topItems, onTool }) {
  const buttons = {};
  fill(bar, left, onTool, buttons);
  fill(top, topItems, onTool, buttons);

  toggle.innerHTML = ICONS.chevronLeft;
  toggle.addEventListener('click', () => {
    prefs.toolbarHidden = !prefs.toolbarHidden;
    savePrefs();
    applyHidden();
  });
  applyHidden();
  return buttons;
}

/** Cambia el contenido de un botón (icono en HTML y texto). */
export function setButton(b, iconHtml, label) {
  b.innerHTML = `${iconHtml}<span>${label}</span>`;
}

function applyHidden() {
  bar.classList.toggle('hidden', prefs.toolbarHidden);
  top.classList.toggle('hidden', prefs.toolbarHidden);
  toggle.classList.toggle('collapsed', prefs.toolbarHidden);
}

export const toolbarWidth = () => (prefs.toolbarHidden ? 40 : bar.offsetWidth + 40);
