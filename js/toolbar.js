// Barra de herramientas ocultable.
import { ICONS } from './icons.js';
import { prefs, savePrefs } from './settings.js';

const bar = document.getElementById('toolbar');
const toggle = document.getElementById('toolbar-toggle');

/**
 * items: [{ id, label, icon, kind: 'tool'|'action', onClick? }] o { sep: true }
 */
export function buildToolbar(items, { onTool }) {
  bar.innerHTML = '';
  const buttons = {};
  for (const it of items) {
    if (it.sep) {
      const s = document.createElement('div');
      s.className = 'sep';
      bar.appendChild(s);
      continue;
    }
    const b = document.createElement('button');
    b.className = 'tool-btn';
    b.dataset.id = it.id;
    b.innerHTML = `${ICONS[it.icon]}<span>${it.label}</span>`;
    b.addEventListener('click', () => {
      if (it.kind === 'tool') onTool(it.id);
      else it.onClick?.();
    });
    bar.appendChild(b);
    buttons[it.id] = b;
  }

  toggle.innerHTML = ICONS.chevronLeft;
  toggle.addEventListener('click', () => {
    prefs.toolbarHidden = !prefs.toolbarHidden;
    savePrefs();
    applyHidden();
  });
  applyHidden();
  return buttons;
}

function applyHidden() {
  bar.classList.toggle('hidden', prefs.toolbarHidden);
  toggle.classList.toggle('collapsed', prefs.toolbarHidden);
}

export const toolbarWidth = () => (prefs.toolbarHidden ? 40 : bar.offsetWidth + 40);
