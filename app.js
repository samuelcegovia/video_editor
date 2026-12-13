// Editor de Video · Copyright (C) 2026 Samuel A. Cegovia C.
// SPDX-License-Identifier: GPL-3.0-only
// Licencia: GNU GPLv3 + término adicional de atribución §7(b) → ver LICENSE

// ===================================================================
// Editor de video ligero – ROUTER / NÚCLEO
// -------------------------------------------------------------------
// 1. Núcleo compartido: estado, referencias DOM y utils.
// 2. Importa los módulos de js/ y los arranca en orden (init*).
// 3. Servicios transversales: notify(), pushUndo()/undo(),
//    nuevo proyecto y limpieza de archivos del servidor.
// 4. Modales informativos: Tutorial y About (autor / licencia).
//
// Reparto de responsabilidades:
//   js/library.js   → biblioteca de medios (vídeo + imagen), subida.
//   js/timeline.js  → timeline, regla, zoom, trim, división, IMÁN,
//                     MODOS de movimiento (mover / insertar / intercambiar).
//   js/player.js    → previsualización (vídeo e imagen), reproducción.
//   js/export.js    → aspecto, resoluciones, recorte y exportación.
//   js/context.js   → menú contextual reutilizable.
//
// NOVEDADES DE ESTA REVISIÓN:
//   · La ayuda fija de la barra lateral pasa al modal "Tutorial".
//   · Nuevo modal "About": autor, año inicial, contacto y licencia.
//   · Con un modal informativo abierto, Esc lo cierra y los atajos
//     del editor quedan BLOQUEADOS (listener en fase de captura).
//   · state.moveMode: 'move' | 'ripple' | 'swap' (persistido).
//   · state.swapPickId: intercambio por clic (menú contextual).
//   · Guía de destino (#dropGuide) y etiqueta flotante (#dragHint).
//   · Los clips ya pueden CRUZAR otros clips al arrastrar y colocarse
//     en cualquier hueco; si no caben, se hace sitio (o se intercambian).
//
// IMPORTANTE (imports circulares seguros): los módulos solo DECLARAN
// funciones en el top-level; el acceso a state/els ocurre al llamarlas.
// ===================================================================
import { initLibrary, renderLibrary }            from './js/library.js';
import { initTimeline, render, setZoom }         from './js/timeline.js';
import { initPlayer, syncPreview, resetPreview } from './js/player.js';
import { initExport }                            from './js/export.js';
import { initContextMenu }                       from './js/context.js';
// ===================================================================
// ESTADO COMPARTIDO (única fuente de verdad)
// ===================================================================
export const state = {
library: [],
clips: [],
playhead: 0,
playing: false,
pxPerSec: 60,
activeClipId: null,
dragging: null,
draggingMediaId: null,
selection: null,       // { start, duration } | null
aspect: null,
aspectCache: {},       // src -> aspect (number | null)
snapEnabled: true,     // imán (se recuerda en localStorage)
snapTarget: null,      // segundo donde se está pegando (guía)
// Modo de movimiento de clips ('move' | 'ripple' | 'swap')
moveMode: 'move',
// Clip "armado" para intercambiar con el siguiente que se clique
swapPickId: null,
};
// ===================================================================
// REFERENCIAS DOM (se resuelven una sola vez)
// ===================================================================
const $ = (id) => document.getElementById(id);
export const els = {
fileInput: $('fileInput'),
previewVideo: $('previewVideo'),
previewImage: $('previewImage'),
previewEmpty: $('previewEmpty'),
playBtn: $('playBtn'),
stopBtn: $('stopBtn'),
scrubber: $('scrubber'),
timeLabel: $('timeLabel'),
zoomSlider: $('zoomSlider'),
zoomValue: $('zoomValue'),
zoomOutBtn: $('zoomOutBtn'),
zoomInBtn: $('zoomInBtn'),
fitZoomBtn: $('fitZoomBtn'),
timeline: $('timeline'),
ruler: $('ruler'),
track: $('track'),
playhead: $('playhead'),
snapGuide: $('snapGuide'),
// Affordances de arrastre
dropGuide: $('dropGuide'),
dragHint: $('dragHint'),
moveModeBtns: Array.from(document.querySelectorAll('.mode-btn')),
exportBtn: $('exportBtn'),
exportModal: $('exportModal'),
cancelExport: $('cancelExport'),
confirmExport: $('confirmExport'),
exportProgress: $('exportProgress'),
progressFill: $('progressFill'),
progressText: $('progressText'),
optResolution: $('optResolution'),
optQuality: $('optQuality'),
optFps: $('optFps'),
optAudio: $('optAudio'),
library: $('library'),
libraryCount: $('libraryCount'),
timelineWrap: document.querySelector('.timeline-wrap'),
trimPreset: $('trimPreset'),
selectionInfo: $('selectionInfo'),
selectionOverlay: $('selectionOverlay'),
selectionLabel: $('selectionLabel'),
splitBtn: $('splitBtn'),
snapToggle: $('snapToggle'),
closeGapsBtn: $('closeGapsBtn'),
newProjectBtn: $('newProjectBtn'),
cleanupBtn: $('cleanupBtn'),
cleanupModal: $('cleanupModal'),
cancelCleanup: $('cancelCleanup'),
confirmCleanup: $('confirmCleanup'),
cleanupResult: $('cleanupResult'),
// NUEVO: modales informativos (Tutorial / About)
tutorialBtn: $('tutorialBtn'),
aboutBtn: $('aboutBtn'),
tutorialModal: $('tutorialModal'),
closeTutorial: $('closeTutorial'),
aboutModal: $('aboutModal'),
closeAbout: $('closeAbout'),
};
// ===================================================================
// UTILIDADES COMUNES
// ===================================================================
export const uid = () => Math.random().toString(36).slice(2, 10);
export const escapeHtml = (s) => String(s).replace(/[&<>"']/g, ch => ({
'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
}[ch]));
export const fmtTime = (s) => {
s = Math.max(0, s || 0);
const m = Math.floor(s / 60);
const sec = Math.floor(s % 60);
const d = Math.floor((s * 10) % 10);
return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${d}`;
};
// Duración total ocupada por la timeline (incluye huecos).
export function totalDuration() {
let end = 0;
for (const c of state.clips) end = Math.max(end, c.timelineStart + (c.outPoint - c.inPoint));
return end;
}
// Clip que ocupa el instante t (o null si hay hueco).
export function findClipAt(t) {
for (const c of state.clips) {
const s = c.timelineStart;
const e = s + (c.outPoint - c.inPoint);
if (t >= s && t < e) return c;
}
return null;
}
// Primer hueco libre a partir de desiredStart (garantiza que no se solape).
// Se sigue usando para "añadir al final" con un clic en la biblioteca.
export function findFreePosition(desiredStart, duration) {
let start = Math.max(0, desiredStart);
const sorted = state.clips.slice().sort((a, b) => a.timelineStart - b.timelineStart);
let changed = true, safety = 0;
while (changed && safety < 500) {
changed = false; safety++;
for (const c of sorted) {
const cEnd = c.timelineStart + (c.outPoint - c.inPoint);
if (start < cEnd && start + duration > c.timelineStart) {
start = cEnd;
changed = true;
}
}
}
return start;
}
// Límites de reproducción (respetan el fragmento seleccionado).
export function playbackStart() {
return state.selection ? state.selection.start : 0;
}
export function playbackEnd() {
return state.selection
? state.selection.start + state.selection.duration
: totalDuration();
}
// ===================================================================
// TOAST / AVISOS
// ===================================================================
let toastEl = null;
let toastTimer = null;
export function notify(message, opts = {}) {
if (!toastEl) {
toastEl = document.createElement('div');
toastEl.className = 'toast';
toastEl.setAttribute('role', 'status');
document.body.appendChild(toastEl);
}
clearTimeout(toastTimer);
toastEl.innerHTML = '';
const icon = document.createElement('span');
icon.className = 'toast-icon';
icon.textContent = opts.icon || 'ℹ️';
toastEl.appendChild(icon);
const msg = document.createElement('span');
msg.className = 'toast-msg';
msg.textContent = message; // textContent → seguro ante HTML
toastEl.appendChild(msg);
if (opts.actionLabel && typeof opts.onAction === 'function') {
const action = document.createElement('button');
action.type = 'button';
action.className = 'toast-action';
action.textContent = opts.actionLabel;
action.addEventListener('click', () => { hideToast(); opts.onAction(); });
toastEl.appendChild(action);
}
const close = document.createElement('button');
close.type = 'button';
close.className = 'toast-close';
close.title = 'Cerrar aviso';
close.textContent = '×';
close.addEventListener('click', hideToast);
toastEl.appendChild(close);
toastEl.classList.add('show');
toastTimer = setTimeout(hideToast, opts.duration ?? (opts.actionLabel ? 8000 : 3200));
}
function hideToast() {
clearTimeout(toastTimer);
if (toastEl) toastEl.classList.remove('show');
}
// ===================================================================
// DESHACER DE 1 NIVEL
// ===================================================================
let undoSnapshot = null;
export function pushUndo() {
undoSnapshot = {
clips: state.clips.map(c => ({ ...c })),
library: state.library.map(m => ({ ...m })),
selection: state.selection ? { ...state.selection } : null,
playhead: state.playhead,
activeClipId: state.activeClipId,
};
}
export function undo() {
if (!undoSnapshot) { notify('Nada que deshacer', { icon: '↩️' }); return; }
const s = undoSnapshot;
undoSnapshot = null; // un solo nivel
stopPlayback();
state.clips = s.clips;
state.library = s.library;
state.selection = s.selection;
state.playhead = s.playhead;
state.activeClipId = s.activeClipId;
state.snapTarget = null;
state.swapPickId = null;
if (els.snapGuide) els.snapGuide.hidden = true;
if (els.dropGuide) els.dropGuide.hidden = true;
if (els.dragHint) els.dragHint.hidden = true;
if (els.trimPreset) {
if (!s.selection) {
els.trimPreset.value = '';
} else {
const v = String(Math.round(s.selection.duration));
const exists = Array.from(els.trimPreset.options).some(o => o.value === v);
els.trimPreset.value = exists ? v : '';
}
}
resetPreview();
renderLibrary();
render();
syncPreview();
notify('Cambios deshechos', { icon: '↩️' });
}
// Pausa sin pasar por player.js (evita más imports circulares).
function stopPlayback() {
if (state.playing) {
state.playing = false;
els.previewVideo.pause();
els.playBtn.textContent = '▶';
}
}
// ===================================================================
// VACIADO DEL PROYECTO EN MEMORIA
// ===================================================================
function clearProjectState() {
stopPlayback();
state.clips = [];
state.library = [];
state.selection = null;
state.playhead = 0;
state.activeClipId = null;
state.dragging = null;
state.draggingMediaId = null;
state.aspect = null;
state.aspectCache = {};
state.snapTarget = null;
state.swapPickId = null;
if (els.snapGuide) els.snapGuide.hidden = true;
if (els.dropGuide) els.dropGuide.hidden = true;
if (els.dragHint) els.dragHint.hidden = true;
if (els.trimPreset) els.trimPreset.value = '';
setZoom(60);
resetPreview();
renderLibrary();
render();
syncPreview();
els.timeline.scrollLeft = 0;
}
// ===================================================================
// NUEVO PROYECTO (deshacible; los archivos siguen en el servidor)
// ===================================================================
function newProject() {
if (state.library.length === 0 && state.clips.length === 0) {
notify('El proyecto ya está vacío', { icon: '📄' });
return;
}
pushUndo();
clearProjectState();
notify('Proyecto nuevo: biblioteca y línea de tiempo vacías', {
icon: '📄', actionLabel: 'Deshacer', onAction: undo,
});
}
// ===================================================================
// LIMPIEZA DE ARCHIVOS DEL SERVIDOR
// ===================================================================
function openCleanupModal() {
if (!els.cleanupModal) return;
els.cleanupResult.hidden = true;
els.cleanupResult.textContent = '';
els.confirmCleanup.disabled = false;
els.cleanupModal.classList.add('open');
}
function closeCleanupModal() {
if (els.cleanupModal) els.cleanupModal.classList.remove('open');
}
async function confirmCleanup() {
els.confirmCleanup.disabled = true;
els.cleanupResult.hidden = false;
els.cleanupResult.textContent = '🧹 Vaciando carpetas del servidor…';
try {
const res = await fetch('export.php?action=cleanup', { method: 'POST' });
const txt = await res.text();
let data;
try { data = JSON.parse(txt); }
catch { throw new Error('Respuesta inválida: ' + txt.slice(0, 200)); }
if (!data.ok) throw new Error(data.error || 'Error de limpieza');
clearProjectState();
undoSnapshot = null;
els.cleanupResult.textContent =
`✅ ${data.files} archivo(s) eliminados · ${data.mb} MB liberados. El proyecto actual se ha vaciado.`;
notify(`Servidor limpio: ${data.files} archivos · ${data.mb} MB liberados`, { icon: '🧹' });
} catch (err) {
console.error('[cleanup]', err);
els.cleanupResult.textContent = '❌ Error: ' + err.message;
} finally {
els.confirmCleanup.disabled = false;
}
}
// ===================================================================
// NUEVO: MODALES INFORMATIVOS (TUTORIAL / ABOUT)
// -------------------------------------------------------------------
// · El contenido de ayuda que antes ocupaba la barra lateral ahora
//   vive en el modal #tutorialModal (contenido estático en index.html).
// · #aboutModal muestra autor, año inicial, contacto y licencia.
// · Mientras haya uno abierto:
//     - Esc lo cierra.
//     - Se BLOQUEAN los atajos del editor: el listener de teclado se
//       registra en fase de CAPTURA y hace stopPropagation(), de modo
//       que el keydown nunca llega al handler de js/timeline.js
//       (registrado en fase de burbuja). Por eso NO hay que modificar
//       timeline.js ni ningún otro módulo.
// · Clic en el fondo oscuro también cierra el modal.
// · Al cerrar, el foco vuelve al botón que lo abrió (accesibilidad).
// ===================================================================
let infoModalOpener = null; // botón que abrió el modal (para devolver el foco)
function openInfoModal(modal, opener = null) {
if (!modal) return;
infoModalOpener = opener;
modal.classList.add('open');
// Foco al botón de cierre → Enter/Espacio lo cierran directamente.
const btn = modal.querySelector('.modal-actions .btn');
if (btn) { try { btn.focus({ preventScroll: true }); } catch (_) { btn.focus(); } }
}
function closeInfoModal(modal) {
if (!modal) return;
modal.classList.remove('open');
if (infoModalOpener) {
try { infoModalOpener.focus({ preventScroll: true }); } catch (_) {}
infoModalOpener = null;
}
}
// Listener en CAPTURA: se ejecuta antes que los atajos de timeline.js.
function onInfoModalKeyDown(e) {
const open = [els.tutorialModal, els.aboutModal]
.find(m => m && m.classList.contains('open'));
if (!open) return; // ningún modal informativo abierto → no interferimos
if (e.key === 'Escape') {
e.preventDefault();
closeInfoModal(open);
}
// El editor no debe recibir teclas mientras el modal está abierto
// (Tab/Enter siguen funcionando con normalidad dentro del modal).
e.stopPropagation();
}
// ===================================================================
// ARRANQUE DE MÓDULOS
// ===================================================================
initContextMenu();
initTimeline();
initLibrary();
initPlayer();
initExport();
els.newProjectBtn.addEventListener('click', newProject);
if (els.cleanupBtn)     els.cleanupBtn.addEventListener('click', openCleanupModal);
if (els.cancelCleanup)  els.cancelCleanup.addEventListener('click', closeCleanupModal);
if (els.confirmCleanup) els.confirmCleanup.addEventListener('click', confirmCleanup);
// --- NUEVO: eventos de los modales Tutorial / About ---
if (els.tutorialBtn) {
els.tutorialBtn.addEventListener('click', () => openInfoModal(els.tutorialModal, els.tutorialBtn));
}
if (els.aboutBtn) {
els.aboutBtn.addEventListener('click', () => openInfoModal(els.aboutModal, els.aboutBtn));
}
if (els.closeTutorial) {
els.closeTutorial.addEventListener('click', () => closeInfoModal(els.tutorialModal));
}
if (els.closeAbout) {
els.closeAbout.addEventListener('click', () => closeInfoModal(els.aboutModal));
}
// Clic en el fondo oscuro (fuera del contenido) → cerrar.
for (const m of [els.tutorialModal, els.aboutModal]) {
if (!m) continue;
m.addEventListener('mousedown', (e) => { if (e.target === m) closeInfoModal(m); });
}
// Esc cierra + bloqueo de atajos del editor (fase de captura, ver arriba).
document.addEventListener('keydown', onInfoModalKeyDown, true);
// Pintado inicial
renderLibrary();
render();
syncPreview();