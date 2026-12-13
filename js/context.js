// Editor de Video · Copyright (C) 2026 Samuel A. Cegovia C.
// SPDX-License-Identifier: GPL-3.0-only
// Licencia: GNU GPLv3 + término adicional de atribución §7(b) → ver LICENSE

// ===================================================================
// MÓDULO: MENÚ CONTEXTUAL (NUEVO)
// -------------------------------------------------------------------
// Menú flotante reutilizable para clic derecho en clips y medios.
//   · Se posiciona junto al cursor y se recoloca si se sale de pantalla.
//   · Se cierra con: clic fuera, Escape, scroll, resize o blur.
//   · Navegable con teclado (↑ / ↓ / Enter / Escape).
//
// API:
//   initContextMenu()               → crea el contenedor (una vez).
//   openContextMenu(x, y, items)    → abre el menú en coordenadas de
//                                     viewport. items: [{ icon, label,
//                                     hint, danger, disabled, onSelect }
//                                     | { separator: true }]
//   closeContextMenu()              → cierre explícito.
//
// No depende de app.js → sin riesgo de imports circulares.
// ===================================================================
let menuEl = null;

export function initContextMenu() {
if (menuEl) return; // idempotente

menuEl = document.createElement('div');
menuEl.className = 'context-menu';
menuEl.hidden = true;
menuEl.setAttribute('role', 'menu');
document.body.appendChild(menuEl);

// Clic fuera → cerrar (mousedown para cerrarlo antes de otros handlers)
document.addEventListener('mousedown', (e) => {
if (!menuEl.hidden && !menuEl.contains(e.target)) closeContextMenu();
});

// Teclado: Escape cierra, flechas mueven el foco entre opciones activas
document.addEventListener('keydown', (e) => {
if (menuEl.hidden) return;
if (e.key === 'Escape') { closeContextMenu(); return; }
if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
e.preventDefault();
const btns = Array.from(menuEl.querySelectorAll('.context-item:not(:disabled)'));
if (btns.length === 0) return;
const i = btns.indexOf(document.activeElement);
const next = e.key === 'ArrowDown'
? (i + 1) % btns.length
: (i - 1 + btns.length) % btns.length;
btns[next].focus({ preventScroll: true });
}
});

// Cualquier scroll (incluido el de la timeline), resize o blur → cerrar
document.addEventListener('scroll', closeContextMenu, true);
window.addEventListener('resize', closeContextMenu);
window.addEventListener('blur', closeContextMenu);
}

export function openContextMenu(x, y, items) {
if (!menuEl) initContextMenu();

// --- construir opciones ---
menuEl.innerHTML = '';
for (const it of items) {
if (it.separator) {
const sep = document.createElement('div');
sep.className = 'context-sep';
menuEl.appendChild(sep);
continue;
}
const b = document.createElement('button');
b.type = 'button';
b.className = 'context-item' + (it.danger ? ' danger' : '');
b.disabled = !!it.disabled;
b.setAttribute('role', 'menuitem');

const icon = document.createElement('span');
icon.className = 'context-icon';
icon.textContent = it.icon || '';
b.appendChild(icon);

const label = document.createElement('span');
label.className = 'context-label';
label.textContent = it.label;
b.appendChild(label);

if (it.hint) {
const hint = document.createElement('span');
hint.className = 'context-hint';
hint.textContent = it.hint;
b.appendChild(hint);
}

b.addEventListener('click', () => {
closeContextMenu();
if (typeof it.onSelect === 'function') it.onSelect();
});
menuEl.appendChild(b);
}

// --- posicionar sin salirse del viewport ---
menuEl.hidden = false;
menuEl.style.left = '0px';
menuEl.style.top = '0px';
const w = menuEl.offsetWidth;
const h = menuEl.offsetHeight;
const left = Math.max(8, Math.min(x, window.innerWidth - w - 8));
const top = Math.max(8, Math.min(y, window.innerHeight - h - 8));
menuEl.style.left = left + 'px';
menuEl.style.top = top + 'px';
menuEl.classList.add('open');

// Foco a la primera opción activa (accesibilidad + teclado)
const first = menuEl.querySelector('.context-item:not(:disabled)');
if (first) first.focus({ preventScroll: true });
}

export function closeContextMenu() {
if (!menuEl || menuEl.hidden) return;
menuEl.hidden = true;
menuEl.classList.remove('open');
}