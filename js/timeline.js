// Editor de Video · Copyright (C) 2026 Samuel A. Cegovia C.
// SPDX-License-Identifier: GPL-3.0-only
// Licencia: GNU GPLv3 + término adicional de atribución §7(b) → ver LICENSE
// 
// ===================================================================
// MÓDULO: LÍNEA DE TIEMPO
// -------------------------------------------------------------------
// Responsabilidades:
//   · Render general (clips de vídeo e imagen, regla, selección, playhead).
//   · Zoom LOGARÍTMICO (slider 0..1000 → 0.5..300 px/s), botones −/+,
//     teclas +/−/F y Ctrl+rueda anclado al puntero.
//   · Drag / trim de clips SIN solaparse nunca al soltar.
//   · MODOS DE MOVIMIENTO (selector 🧲 / ⏩ / 🔁, teclas 1/2/3):
//       move   → el clip CRUZA libremente otros clips mientras arrastras;
//                al soltar, si cabe en el hueco se coloca; si no cabe,
//                se hace sitio desplazando los siguientes (el hueco de
//                origen se conserva).
//       ripple → insertar: cierra el hueco de origen y abre sitio en el
//                destino (la duración total no cambia).
//       swap   → intercambiar: suelta sobre otro clip y se intercambian
//                sus posiciones (con corrección mínima de solapes).
//   · IMÁN al arrastrar: pega a bordes/cursor cuando el hueco es ≤ 3 s.
//   · "Cerrar huecos": cierra TODOS los huecos (sin límite).
//   · Selección de fragmento (presets + overlay arrastrable).
//   · Dividir en el cursor (botón ✂️ / tecla S / menú contextual).
//   · Cursor rojo colocable con clic/arrastre en la regla o la pista.
//   · Guía de destino (#dropGuide) + etiqueta flotante (#dragHint)
//     que explican en vivo qué pasará al soltar.
//
// Depende de: app.js (núcleo), player.js y context.js.
// NO ejecuta código en el top-level: todo se registra en initTimeline().
// ===================================================================
import {
state, els, uid, fmtTime, totalDuration, findClipAt, notify, pushUndo, undo
} from '../app.js';
import { togglePlay, syncPreview, resetPreview, updateScrubber } from './player.js';
import { openContextMenu } from './context.js';

// --- constantes de edición ---
const SPLIT_MARGIN = 0.05;   // margen mínimo (s) para poder dividir
const MIN_CLIP     = 0.1;    // duración mínima (s) de un clip al trimar
export const SNAP_SECONDS = 3;   // hueco máximo que el imán cierra AL ARRASTRAR
const SNAP_PX      = 10;     // tolerancia (px) para alinear con el cursor rojo

// --- constantes de zoom (escala logarítmica) ---
export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 300;
const ZOOM_STEPS = 1000;

const SNAP_KEY = 'vd_editor_snap';
const MODE_KEY = 'vd_editor_move_mode';
const MODES = ['move', 'ripple', 'swap'];
const MODE_MSG = {
move:   '🧲 Mover: arrastra a cualquier posición; si no cabe, se hace sitio',
ripple: '⏩ Insertar (ripple): cierra el hueco de origen y abre sitio en el destino',
swap:   '🔁 Intercambiar: suelta el clip sobre otro para cambiar sus posiciones',
};
const MODE_ICON = { move: '🧲', ripple: '⏩', swap: '🔁' };

// ===================================================================
// UTILIDADES INTERNAS
// ===================================================================
const clipDur = (c) => c.outPoint - c.inPoint;
const byStart = (a, b) => a.timelineStart - b.timelineStart;
const sortedClips = () => state.clips.slice().sort(byStart);

// ===================================================================
// REGISTRO DE EVENTOS
// ===================================================================
export function initTimeline() {
// ---------- preferencia del imán (persistida) ----------
try {
const saved = localStorage.getItem(SNAP_KEY);
if (saved !== null) state.snapEnabled = (saved === '1');
} catch (_) {}
if (els.snapToggle) {
els.snapToggle.checked = state.snapEnabled;
paintSnapToggle();
els.snapToggle.addEventListener('change', () => {
state.snapEnabled = els.snapToggle.checked;
try { localStorage.setItem(SNAP_KEY, state.snapEnabled ? '1' : '0'); } catch (_) {}
paintSnapToggle();
notify(
state.snapEnabled
? `Imán activado: los huecos de ${SNAP_SECONDS} s o menos se cierran al arrastrar`
: 'Imán desactivado: colocación libre (puede quedar hueco)',
{ icon: '🧲', duration: 2400 }
);
focusTimeline();
});
}

// ---------- modo de movimiento (persistido) ----------
try {
const savedMode = localStorage.getItem(MODE_KEY);
if (savedMode && MODES.includes(savedMode)) state.moveMode = savedMode;
} catch (_) {}
for (const b of (els.moveModeBtns || [])) {
b.addEventListener('click', () => { setMoveMode(b.dataset.mode); focusTimeline(); });
}
paintMoveMode();

// ---------- arrastrar el overlay de selección ----------
if (els.selectionOverlay) {
els.selectionOverlay.addEventListener('mousedown', (e) => {
if (e.button !== 0 || !state.selection) return;
e.preventDefault();
e.stopPropagation();
focusTimeline();
if (state.playing) togglePlay();
const origX = e.clientX;
const origStart = state.selection.start;
const total = totalDuration();
const dur = state.selection.duration;
const onMove = (ev) => {
const dt = (ev.clientX - origX) / state.pxPerSec;
let ns = origStart + dt;
ns = Math.max(0, Math.min(ns, Math.max(0, total - dur)));
state.selection.start = ns;
if (state.playhead < ns) state.playhead = ns;
if (state.playhead > ns + dur) state.playhead = ns;
renderSelection();
updatePlayhead();
updateScrubber();
};
const onUp = () => {
document.removeEventListener('mousemove', onMove);
document.removeEventListener('mouseup', onUp);
};
document.addEventListener('mousemove', onMove);
document.addEventListener('mouseup', onUp);
});
}

// ---------- preset de duración del fragmento ----------
if (els.trimPreset) {
els.trimPreset.addEventListener('change', () => {
const val = els.trimPreset.value;
if (!val) clearSelection();
else setSelection(parseInt(val, 10));
focusTimeline();
});
}

// ---------- zoom: slider logarítmico y largo ----------
els.zoomSlider.addEventListener('input', () => {
setZoom(sliderToZoom(els.zoomSlider.value));
});
if (els.zoomOutBtn) els.zoomOutBtn.addEventListener('click', () => {
setZoom(state.pxPerSec / 1.25); focusTimeline();
});
if (els.zoomInBtn) els.zoomInBtn.addEventListener('click', () => {
setZoom(state.pxPerSec * 1.25); focusTimeline();
});
if (els.fitZoomBtn) els.fitZoomBtn.addEventListener('click', () => {
fitTimeline(); focusTimeline();
});

// Ctrl + rueda (o pinch del trackpad) → zoom anclado al puntero
els.timeline.addEventListener('wheel', (e) => {
if (!e.ctrlKey && !e.metaKey) return;
e.preventDefault();
const factor = Math.exp(-e.deltaY * 0.0015);
setZoom(state.pxPerSec * factor, { anchorClientX: e.clientX });
}, { passive: false });

// ---------- botones de edición ----------
if (els.splitBtn) els.splitBtn.addEventListener('click', () => {
splitAtPlayhead(); focusTimeline();
});
if (els.closeGapsBtn) els.closeGapsBtn.addEventListener('click', () => {
closeGaps(); focusTimeline();
});

// ---------- clic / arrastre en la REGLA → mover el cursor rojo ----------
els.ruler.addEventListener('mousedown', (e) => {
if (e.button !== 0) return;
e.preventDefault();
focusTimeline();
if (state.playing) togglePlay();
seekTo(timeFromClientX(e.clientX));
const onMove = (ev) => seekTo(timeFromClientX(ev.clientX));
const onUp = () => {
document.removeEventListener('mousemove', onMove);
document.removeEventListener('mouseup', onUp);
};
document.addEventListener('mousemove', onMove);
document.addEventListener('mouseup', onUp);
});

// ---------- clic en el FONDO de la pista → mover el cursor ----------
els.track.addEventListener('mousedown', (e) => {
if (e.button !== 0) return;
if (e.target.closest('.clip')) return;
if (e.target.closest('.selection-overlay')) return;
e.preventDefault();
focusTimeline();
if (state.playing) togglePlay();
if (state.swapPickId != null) cancelSwapPick();
state.activeClipId = null;
seekTo(timeFromClientX(e.clientX));
renderTimeline();
});

// ---------- teclado ----------
document.addEventListener('keydown', onGlobalKeyDown);

// Si la ventana pierde el foco a mitad de un arrastre, lo cancelamos
// limpiamente para no dejar el clip "fantasma" en una posición rara.
window.addEventListener('blur', cancelDrag);

// Estado visual inicial del zoom
syncZoomUI();
}

// ===================================================================
// MODOS DE MOVIMIENTO
// ===================================================================
function setMoveMode(mode, opts = {}) {
if (!MODES.includes(mode)) return;
state.moveMode = mode;
try { localStorage.setItem(MODE_KEY, mode); } catch (_) {}
cancelSwapPick(true);
paintMoveMode();
if (!opts.silent) notify(MODE_MSG[mode], { icon: MODE_ICON[mode], duration: 2800 });
}
function paintMoveMode() {
for (const b of (els.moveModeBtns || [])) {
const active = b.dataset.mode === state.moveMode;
b.classList.toggle('active', active);
b.setAttribute('aria-pressed', active ? 'true' : 'false');
}
if (els.timeline) els.timeline.dataset.moveMode = state.moveMode;
}

// ===================================================================
// INTERCAMBIO POR CLIC (menú contextual → "Intercambiar posición…")
// ===================================================================
export function armSwapPick(id) {
const clip = state.clips.find(c => c.id === id);
if (!clip) return;
state.swapPickId = id;
state.activeClipId = id;
renderTimeline();
notify(`🔁 «${clip.name}» listo para intercambiar: haz clic en otro clip (Esc cancela)`, {
icon: '🔁', duration: 6000,
});
}
function cancelSwapPick(silent = false) {
if (state.swapPickId == null) return;
state.swapPickId = null;
renderTimeline();
if (!silent) notify('Intercambio cancelado', { icon: '🔁', duration: 1500 });
}

// Intercambia las posiciones de dos clips y corrige solapes empujando
// lo mínimo imprescindible hacia la derecha (nunca quedan solapes).
export function swapClips(a, b) {
if (!a || !b || a.id === b.id) return;
const sa = a.timelineStart, sb = b.timelineStart;
a.timelineStart = sb;
b.timelineStart = sa;
resolveOverlaps();
state.activeClipId = a.id;
}
function resolveOverlaps() {
let cursor = 0;
for (const c of sortedClips()) {
if (c.timelineStart < cursor - 1e-6) c.timelineStart = cursor;
cursor = c.timelineStart + clipDur(c);
}
}

// ===================================================================
// PLANIFICACIÓN DE INSERCIÓN (pura: no muta el estado)
// -------------------------------------------------------------------
// Devuelve qué pasará si un clip de duración `dur` se suelta en `t`:
//   { type:'place',  start, index, pushIds:[] }  → cabe en un hueco.
//   { type:'insert', start, index, pushIds:[…] } → no cabe: se empujan
//     esos clips a la derecha para hacer sitio.
// `excludeId` = clip que se está moviendo (no cuenta como obstáculo).
// ===================================================================
function planInsertion(t, dur, snap, excludeId) {
const others = state.clips.filter(c => c.id !== excludeId).sort(byStart);
const tol = SNAP_PX / state.pxPerSec;
let prevEnd = 0;

for (let i = 0; i < others.length; i++) {
const c = others[i];
const cs = c.timelineStart;
const ce = cs + clipDur(c);

// --- t cae en el hueco ANTES de este clip ---
if (t < cs - 1e-6) {
let start = Math.max(t, prevEnd);
if (snap) {
if (start - prevEnd <= SNAP_SECONDS) start = prevEnd;
else if (Math.abs(start - state.playhead) <= tol) start = Math.max(prevEnd, state.playhead);
else if (Math.abs(start + dur - state.playhead) <= tol) start = Math.max(prevEnd, state.playhead - dur);
}
if (start + dur <= cs + 1e-6) {
return { type: 'place', start, index: i, pushIds: [] };
}
// No cabe en el hueco → insertamos en `start` y empujamos este clip
// y todos los siguientes. Como cs >= start, nunca queda solape.
return { type: 'insert', start, index: i, pushIds: others.slice(i).map(x => x.id) };
}

// --- t cae DENTRO de este clip → insertamos justo antes de él ---
if (t < ce) {
let start = cs;
if (snap && start - prevEnd <= SNAP_SECONDS) start = prevEnd;
return { type: 'insert', start, index: i, pushIds: others.slice(i).map(x => x.id) };
}

prevEnd = ce;
}

// --- t cae después de todos los clips ---
let start = Math.max(t, prevEnd);
if (snap && start - prevEnd <= SNAP_SECONDS) start = prevEnd;
return { type: 'place', start, index: others.length, pushIds: [] };
}

// Aplica un plan de inserción. El clip puede estar o no en state.clips.
function applyInsertion(clip, plan) {
const dur = clipDur(clip);
for (const id of (plan.pushIds || [])) {
const c = state.clips.find(x => x.id === id);
if (c) c.timelineStart += dur;
}
clip.timelineStart = plan.start;
if (!state.clips.some(c => c.id === clip.id)) state.clips.push(clip);
}

// API para library.js: inserta un clip NUEVO en el punto soltado.
// Devuelve el plan aplicado (para que la biblioteca pueda avisar).
export function insertClipAtTime(clip, t, snap) {
const plan = planInsertion(Math.max(0, t), clipDur(clip), snap, clip.id);
if (plan.type === 'place') {
clip.timelineStart = plan.start;
state.clips.push(clip);
} else {
applyInsertion(clip, plan);
}
return plan;
}

// Extrae un clip cerrando el hueco que deja (ripple delete).
function extractClip(clip) {
const dur = clipDur(clip);
const origStart = clip.timelineStart;
state.clips = state.clips.filter(c => c.id !== clip.id);
for (const c of state.clips) {
if (c.timelineStart >= origStart + dur - 1e-6) {
c.timelineStart = Math.max(0, c.timelineStart - dur);
}
}
return { origStart, dur };
}

// Mover un clip al inicio / al final (menú contextual). Ripple.
export function moveClipTo(id, where) {
const clip = state.clips.find(c => c.id === id);
if (!clip) return;
if (state.playing) togglePlay();
pushUndo();
const { dur } = extractClip(clip);
const t = where === 'start' ? 0 : totalDuration();
const plan = planInsertion(t, dur, false, clip.id);
applyInsertion(clip, plan);
afterEdit(where === 'start' ? '⏮ Clip movido al inicio' : '⏭ Clip movido al final',
where === 'start' ? '⏮' : '⏭');
}

// ===================================================================
// ATAJOS DE TECLADO
// ===================================================================
function isTypingTarget(el) {
if (!el || !el.tagName) return false;
const tag = el.tagName.toUpperCase();
if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
if (el.isContentEditable) return true;
if (tag === 'INPUT') {
const t = (el.getAttribute('type') || 'text').toLowerCase();
return !['range', 'checkbox', 'radio', 'button', 'submit', 'reset', 'file', 'color'].includes(t);
}
return false;
}
function onGlobalKeyDown(e) {
// No interferir con menú contextual ni con modales abiertos
if (e.target && e.target.closest && e.target.closest('.context-menu')) return;
if (els.exportModal && els.exportModal.classList.contains('open')) return;
if (els.cleanupModal && els.cleanupModal.classList.contains('open')) return;

// Escape: cancela arrastre en curso o intercambio armado
if (e.key === 'Escape') {
if (state.dragging) { cancelDrag(); return; }
if (state.swapPickId != null) { cancelSwapPick(); return; }
}

const typing = isTypingTarget(e.target);
const mod = e.ctrlKey || e.metaKey;

if (mod && !e.altKey && e.key.toLowerCase() === 'z') {
if (typing) return;
e.preventDefault();
undo();
return;
}
if (typing || mod || e.altKey) return;
if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && e.target === els.zoomSlider) return;

switch (e.key) {
case ' ':
case 'Spacebar':
e.preventDefault(); togglePlay(); break;
case 's': case 'S':
e.preventDefault(); splitAtPlayhead(); break;
case '1': setMoveMode('move'); break;
case '2': setMoveMode('ripple'); break;
case '3': setMoveMode('swap'); break;
case 'Delete': case 'Backspace':
if (!state.activeClipId) return;
e.preventDefault();
deleteClip(state.activeClipId, { ripple: e.shiftKey });
break;
case 'f': case 'F':
e.preventDefault(); fitTimeline(); break;
case '+': case '=':
e.preventDefault(); setZoom(state.pxPerSec * 1.25); break;
case '-': case '_':
e.preventDefault(); setZoom(state.pxPerSec / 1.25); break;
case 'Home':
e.preventDefault(); seekTo(0); break;
case 'End':
e.preventDefault(); seekTo(totalDuration()); break;
case 'ArrowLeft':
e.preventDefault(); seekTo(state.playhead - (e.shiftKey ? 5 : 1)); break;
case 'ArrowRight':
e.preventDefault(); seekTo(state.playhead + (e.shiftKey ? 5 : 1)); break;
}
}
function focusTimeline() {
try { els.timeline.focus({ preventScroll: true }); }
catch (_) { try { els.timeline.focus(); } catch (__) {} }
}

// ===================================================================
// CURSOR ROJO (PLAYHEAD)
// ===================================================================
function timeFromClientX(clientX) {
const rect = els.track.getBoundingClientRect();
return Math.max(0, (clientX - rect.left) / state.pxPerSec);
}
export function seekTo(t) {
const total = totalDuration();
state.playhead = Math.max(0, Math.min(t, total));
updateScrubber();
updatePlayhead();
syncPreview();
ensurePlayheadVisible();
}
function ensurePlayheadVisible() {
const x = state.playhead * state.pxPerSec;
const left = els.timeline.scrollLeft;
const w = els.timeline.clientWidth;
if (x < left + 20) els.timeline.scrollLeft = Math.max(0, x - 40);
else if (x > left + w - 20) els.timeline.scrollLeft = Math.max(0, x - w + 60);
}

// ===================================================================
// ZOOM LOGARÍTMICO
// ===================================================================
function roundZoom(px) {
if (px < 2)  return Math.round(px * 100) / 100;
if (px < 20) return Math.round(px * 10) / 10;
return Math.round(px);
}
function clampZoom(px) {
return roundZoom(Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, px || ZOOM_MIN)));
}
function sliderToZoom(v) {
const r = Math.max(0, Math.min(1, (parseFloat(v) || 0) / ZOOM_STEPS));
return clampZoom(ZOOM_MIN * Math.pow(ZOOM_MAX / ZOOM_MIN, r));
}
function zoomToSlider(px) {
const p = Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, px));
return Math.round(Math.log(p / ZOOM_MIN) / Math.log(ZOOM_MAX / ZOOM_MIN) * ZOOM_STEPS);
}
function fmtZoom(px) {
if (px < 1)  return px.toFixed(2);
if (px < 10) return px.toFixed(1);
return String(Math.round(px));
}
function syncZoomUI() {
els.zoomSlider.value = String(zoomToSlider(state.pxPerSec));
if (els.zoomValue) els.zoomValue.textContent = fmtZoom(state.pxPerSec);
}
/**
* Cambia el zoom manteniendo fijo un punto de referencia:
*   opts.anchorClientX → coordenada de pantalla (Ctrl+rueda)
*   por defecto: el playhead si está visible; si no, el centro de la vista.
*/
export function setZoom(px, opts = {}) {
const oldPx = state.pxPerSec;
const next = clampZoom(px);
if (Math.abs(next - oldPx) < 1e-9) { syncZoomUI(); return; }
const viewW = Math.max(1, els.timeline.clientWidth);
let anchorX;
if (opts.anchorClientX != null) {
anchorX = opts.anchorClientX - els.timeline.getBoundingClientRect().left;
} else {
const phX = state.playhead * oldPx - els.timeline.scrollLeft;
anchorX = (phX >= 0 && phX <= viewW) ? phX : viewW / 2;
}
anchorX = Math.max(0, Math.min(anchorX, viewW));
const anchorTime = (els.timeline.scrollLeft + anchorX) / oldPx;
state.pxPerSec = next;
syncZoomUI();
renderTimeline();
renderRuler();
renderSelection();
renderSnapGuide();
renderDropGuide();
updatePlayhead();
els.timeline.scrollLeft = Math.max(0, anchorTime * next - anchorX);
}
export function fitTimeline() {
const total = totalDuration();
const usable = Math.max(200, els.timeline.clientWidth - 24);
const px = total > 0 ? usable / total : 60;
setZoom(px);
els.timeline.scrollLeft = 0;
}

// ===================================================================
// IMÁN DE CLIPS (al arrastrar / soltar: huecos ≤ SNAP_SECONDS)
// ===================================================================
function paintSnapToggle() {
if (!els.snapToggle) return;
const label = els.snapToggle.closest('.snap-toggle');
if (label) label.classList.toggle('off', !state.snapEnabled);
}
function snapActive(e) {
return state.snapEnabled && !(e && e.altKey);
}
// Punto "imantado" más cercano por debajo de desiredStart (o 0).
export function magnetizeStart(desiredStart) {
let start = Math.max(0, desiredStart);
if (!state.snapEnabled) return start;
let bestEnd = 0;
for (const c of state.clips) {
const e = c.timelineStart + clipDur(c);
if (e <= start + 1e-6 && e > bestEnd) bestEnd = e;
}
if (start - bestEnd <= SNAP_SECONDS) start = bestEnd;
return start;
}
function setSnapTarget(t) {
state.snapTarget = t;
renderSnapGuide();
}
function renderSnapGuide() {
const g = els.snapGuide;
if (!g) return;
if (state.snapTarget == null) { g.hidden = true; return; }
g.hidden = false;
g.style.left = (state.snapTarget * state.pxPerSec) + 'px';
}

// ===================================================================
// GUÍA DE DESTINO + ETIQUETA FLOTANTE (feedback durante el arrastre)
// ===================================================================
function renderDropGuide() {
const g = els.dropGuide;
if (!g) return;
const d = state.dragging;
if (!d || !d.moved || d.mode === 'swap' || d.mode === 'trim-left' || d.mode === 'trim-right' || !d.plan) {
g.hidden = true;
return;
}
g.hidden = false;
g.style.left = (d.plan.start * state.pxPerSec) + 'px';
g.classList.toggle('insert', d.plan.type === 'insert');
}
function showDragHint(clientX, clientY, text) {
const h = els.dragHint;
if (!h) return;
h.hidden = false;
h.textContent = text;
// Evitar que se salga por la derecha / abajo del viewport
const pad = 14;
h.style.left = '0px';
h.style.top = '0px';
const w = h.offsetWidth, hh = h.offsetHeight;
const left = Math.min(clientX + pad, window.innerWidth - w - 8);
const top = Math.min(clientY + pad + 6, window.innerHeight - hh - 8);
h.style.left = Math.max(8, left) + 'px';
h.style.top = Math.max(8, top) + 'px';
}
function hideDragAffordances() {
if (els.dropGuide) els.dropGuide.hidden = true;
if (els.dragHint) els.dragHint.hidden = true;
}

// ===================================================================
// CERRAR HUECOS / PEGAR AL ANTERIOR
// ===================================================================
/**
* Cierra huecos existentes moviendo los clips a la izquierda.
* maxGap por defecto = Infinity → el botón cierra TODOS los huecos.
*/
export function closeGaps(maxGap = Infinity) {
if (state.clips.length === 0) {
notify('No hay clips en la línea de tiempo', { icon: '🧲' });
return;
}
const sorted = sortedClips();
const moves = [];
let cursor = 0, closed = 0, fixed = 0, big = 0;
for (const c of sorted) {
const dur = clipDur(c);
const gap = c.timelineStart - cursor;
let ns = c.timelineStart;
if (gap < -0.001)                              { ns = cursor; fixed++; }
else if (gap > 0.001 && gap <= maxGap + 1e-6)  { ns = cursor; closed++; }
else if (gap > 0.001)                          { big++; }
if (Math.abs(ns - c.timelineStart) > 1e-6) moves.push({ id: c.id, start: ns });
cursor = ns + dur;
}
if (moves.length === 0) {
notify(
maxGap === Infinity
? 'Los clips ya están pegados: no hay huecos'
: `No hay huecos de ${SNAP_SECONDS} s o menos`,
{ icon: '🧲' }
);
return;
}
if (state.playing) togglePlay();
pushUndo();
for (const m of moves) {
const c = state.clips.find(x => x.id === m.id);
if (c) c.timelineStart = m.start;
}
validateSelection();
render();
syncPreview();
const parts = [];
if (closed) parts.push(`${closed} hueco(s) cerrado(s)`);
if (fixed)  parts.push(`${fixed} solape(s) corregido(s)`);
if (big)    parts.push(`${big} hueco(s) grande(s) intactos`);
notify(parts.join(' · '), { icon: '🧲', actionLabel: 'Deshacer', onAction: undo });
}

// Pega un clip concreto al final del anterior (o al inicio si es el primero).
export function glueToPrevious(id) {
const clip = state.clips.find(c => c.id === id);
if (!clip) return;
const sorted = sortedClips();
const idx = sorted.findIndex(c => c.id === id);
const prev = sorted[idx - 1];
const target = prev ? prev.timelineStart + clipDur(prev) : 0;
if (Math.abs(clip.timelineStart - target) < 0.005) {
notify(prev ? 'Ese clip ya está pegado al anterior' : 'Ese clip ya está al inicio', { icon: '🧲' });
return;
}
if (state.playing) togglePlay();
pushUndo();
clip.timelineStart = target;
resolveOverlaps();
state.activeClipId = clip.id;
validateSelection();
render();
syncPreview();
notify(prev ? 'Clip pegado al anterior (sin hueco)' : 'Clip movido al inicio (sin hueco)', {
icon: '🧲', actionLabel: 'Deshacer', onAction: undo,
});
}

// ===================================================================
// SELECCIÓN DE FRAGMENTO
// ===================================================================
export function setSelection(durationSec) {
const total = totalDuration();
if (total <= 0) {
state.selection = null;
renderSelection();
return;
}
const dur = Math.min(durationSec, total);
let start = state.playhead;
if (start + dur > total) start = Math.max(0, total - dur);
if (start < 0) start = 0;
state.selection = { start, duration: dur };
if (state.playhead < start) state.playhead = start;
if (state.playhead > start + dur) state.playhead = start;
renderSelection();
updateScrubber();
updatePlayhead();
syncPreview();
}
export function clearSelection() {
state.selection = null;
if (els.trimPreset) els.trimPreset.value = '';
renderSelection();
updateScrubber();
updatePlayhead();
syncPreview();
}
export function validateSelection() {
if (!state.selection) return;
const total = totalDuration();
if (total <= 0) {
state.selection = null;
if (els.trimPreset) els.trimPreset.value = '';
return;
}
if (state.selection.duration > total + 0.01) {
state.selection = null;
if (els.trimPreset) els.trimPreset.value = '';
return;
}
if (state.selection.start + state.selection.duration > total) {
state.selection.start = Math.max(0, total - state.selection.duration);
}
if (state.selection.start < 0) state.selection.start = 0;
}
export function renderSelection() {
const ov = els.selectionOverlay;
if (!ov) return;
if (!state.selection) {
ov.hidden = true;
if (els.selectionInfo) els.selectionInfo.textContent = 'Sin selección (modo libre)';
return;
}
ov.hidden = false;
const { start, duration } = state.selection;
ov.style.left = (start * state.pxPerSec) + 'px';
ov.style.width = Math.max(4, duration * state.pxPerSec) + 'px';
if (els.selectionLabel) els.selectionLabel.textContent = `✂️ ${fmtTime(duration)}`;
if (els.selectionInfo) {
els.selectionInfo.textContent =
`Fragmento: ${fmtTime(duration)} · ${fmtTime(start)} → ${fmtTime(start + duration)}`;
}
}

// ===================================================================
// RENDER GENERAL
// ===================================================================
export function render() {
validateSelection();
renderTimeline();
renderRuler();
renderSelection();
renderSnapGuide();
renderDropGuide();
updateScrubber();
updatePlayhead();
}
export function renderTimeline() {
els.track.innerHTML = '';
const total = totalDuration();
const width = Math.max(total * state.pxPerSec, els.timeline.clientWidth);
els.track.style.width = width + 'px';
els.ruler.style.width = width + 'px';

const d = state.dragging;
const pushSet = (d && d.plan && d.plan.type === 'insert') ? new Set(d.plan.pushIds) : null;

for (const clip of state.clips) {
const el = document.createElement('div');
el.className = 'clip' + (clip.id === state.activeClipId ? ' active' : '');
if (clip.type === 'image') el.classList.add('image');
el.dataset.id = clip.id;

const dur = clipDur(clip);
const w = Math.max(3, dur * state.pxPerSec);
el.style.left = (clip.timelineStart * state.pxPerSec) + 'px';
el.style.width = w + 'px';
el.title = `${clip.name}\n` +
`${clip.type === 'image' ? 'Imagen' : 'Vídeo'} · Duración: ${fmtTime(dur)} · Inicio: ${fmtTime(clip.timelineStart)}`;

if (w < 48) el.classList.add('clip-narrow');
if (w < 16) el.classList.add('clip-tiny');

// --- feedback de arrastre / intercambio ---
if (d && d.moved && d.clipId === clip.id &&
(d.mode === 'move' || d.mode === 'ripple' || d.mode === 'swap')) {
el.classList.add('drag-ghost');
}
if (d && d.swapTargetId === clip.id) el.classList.add('swap-target');
if (state.swapPickId === clip.id) el.classList.add('swap-source');
if (pushSet && pushSet.has(clip.id)) el.classList.add('will-push');
if (d && d.clipId === clip.id && state.snapTarget != null &&
(d.mode === 'move' || d.mode === 'ripple')) {
el.classList.add('snapped');
}

if (clip.thumb) {
const th = document.createElement('div');
th.className = 'clip-thumb';
th.style.backgroundImage = `url(${clip.thumb})`;
el.appendChild(th);
}
const label = document.createElement('div');
label.className = 'clip-label';
label.textContent = clip.name;
el.appendChild(label);

const lh = document.createElement('div');
lh.className = 'trim-handle left';
lh.dataset.handle = 'left';
el.appendChild(lh);
const rh = document.createElement('div');
rh.className = 'trim-handle right';
rh.dataset.handle = 'right';
el.appendChild(rh);

el.addEventListener('mousedown', onClipMouseDown);
el.addEventListener('contextmenu', (e) => onClipContextMenu(e, clip));
els.track.appendChild(el);
}
}
export function renderRuler() {
els.ruler.innerHTML = '';
const total = totalDuration();
const px = state.pxPerSec;
const width = Math.max(total * px, els.timeline.clientWidth);
const steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 1800, 3600, 7200];
let step = steps[steps.length - 1];
for (const s of steps) {
if (s * px >= 70) { step = s; break; }
}
const maxT = Math.max(total, width / px);
for (let t = 0; t <= maxT; t += step) {
const x = t * px;
if (x > width + 50) break;
const m = document.createElement('div');
m.className = 'ruler-mark';
m.style.left = x + 'px';
m.textContent = fmtTime(t);
els.ruler.appendChild(m);
}
}
export function updatePlayhead() {
els.playhead.style.left = (state.playhead * state.pxPerSec) + 'px';
updateSplitButton();
}
function updateSplitButton() {
if (!els.splitBtn) return;
const c = findClipAt(state.playhead);
let ok = false;
if (c) {
const off = state.playhead - c.timelineStart;
const d = clipDur(c);
ok = off >= SPLIT_MARGIN && (d - off) >= SPLIT_MARGIN;
}
els.splitBtn.disabled = !ok;
}

// ===================================================================
// DIVIDIR CLIP EN EL CURSOR ROJO
// ===================================================================
export function splitAtPlayhead() {
const clip = findClipAt(state.playhead);
if (!clip) {
notify('No hay ningún clip bajo el cursor rojo (haz clic en la regla para colocarlo)', { icon: '✂️' });
return;
}
const offset = state.playhead - clip.timelineStart;
const dur = clipDur(clip);
if (offset < SPLIT_MARGIN || (dur - offset) < SPLIT_MARGIN) {
notify('Mueve el cursor dentro del clip, lejos de sus bordes, para dividir', { icon: '✂️' });
return;
}
if (state.playing) togglePlay();
pushUndo();
const idx = state.clips.findIndex(c => c.id === clip.id);
const cut = clip.inPoint + offset;
const left  = { ...clip, id: uid(), outPoint: cut };
const right = { ...clip, id: uid(), inPoint: cut, timelineStart: state.playhead };
state.clips.splice(idx, 1, left, right);
state.activeClipId = right.id;
validateSelection();
render();
syncPreview();
notify('Clip dividido en dos', { icon: '✂️', actionLabel: 'Deshacer', onAction: undo });
}

// ===================================================================
// ELIMINAR CLIP
//   opts.ripple = true → además cierra el hueco que deja (⇧Supr)
// ===================================================================
export function deleteClip(id, opts = {}) {
const clip = state.clips.find(c => c.id === id);
if (!clip) return;
const ripple = !!opts.ripple;
if (state.playing) togglePlay();
pushUndo();
const start = clip.timelineStart;
const dur = clipDur(clip);
const end = start + dur;
state.clips = state.clips.filter(c => c.id !== id);
if (ripple) {
for (const c of state.clips) {
if (c.timelineStart >= end - 1e-6) {
c.timelineStart = Math.max(0, c.timelineStart - dur);
}
}
}
if (state.activeClipId === id) state.activeClipId = null;
if (state.swapPickId === id) state.swapPickId = null;
resetPreview();
validateSelection();
render();
syncPreview();
notify(
ripple
? `«${clip.name}» eliminado y hueco cerrado`
: `«${clip.name}» eliminado de la línea de tiempo`,
{ icon: '🗑', actionLabel: 'Deshacer', onAction: undo }
);
}

// ===================================================================
// MENÚ CONTEXTUAL DE CLIP
// ===================================================================
function onClipContextMenu(e, clip) {
e.preventDefault();
e.stopPropagation();
state.activeClipId = clip.id;
renderTimeline();

const t = state.playhead;
const clipEnd = clip.timelineStart + clipDur(clip);
const canSplit = t > clip.timelineStart + SPLIT_MARGIN && t < clipEnd - SPLIT_MARGIN;

const sorted = sortedClips();
const idx = sorted.findIndex(c => c.id === clip.id);
const prev = sorted[idx - 1];
const next = sorted[idx + 1];
const glueTarget = prev ? prev.timelineStart + clipDur(prev) : 0;
const canGlue = Math.abs(clip.timelineStart - glueTarget) >= 0.005;

const items = [
{ icon: '⏮', label: 'Cursor al inicio del clip',
onSelect: () => seekTo(clip.timelineStart) },
{ icon: '✂️', label: 'Dividir en el cursor', hint: 'S',
disabled: !canSplit, onSelect: splitAtPlayhead },
{ separator: true },
{ icon: '🔁', label: 'Intercambiar posición…', hint: 'clic en otro clip',
onSelect: () => armSwapPick(clip.id) },
];
if (prev) items.push({
icon: '🔁', label: 'Intercambiar con el anterior',
onSelect: () => { pushUndo(); swapClips(clip, prev); afterEdit('🔁 Posiciones intercambiadas', '🔁'); },
});
if (next) items.push({
icon: '🔁', label: 'Intercambiar con el siguiente',
onSelect: () => { pushUndo(); swapClips(clip, next); afterEdit('🔁 Posiciones intercambiadas', '🔁'); },
});
items.push(
{ icon: '⏮', label: 'Mover al inicio de la timeline',
onSelect: () => moveClipTo(clip.id, 'start') },
{ icon: '⏭', label: 'Mover al final de la timeline',
onSelect: () => moveClipTo(clip.id, 'end') },
{ separator: true },
{ icon: '🧲', label: prev ? 'Pegar al clip anterior' : 'Pegar al inicio (0)',
disabled: !canGlue, onSelect: () => glueToPrevious(clip.id) },
{ icon: '🧲', label: 'Cerrar todos los huecos',
onSelect: () => closeGaps(Infinity) },
{ separator: true },
{ icon: '🗑', label: 'Eliminar clip', hint: 'Supr', danger: true,
onSelect: () => deleteClip(clip.id) },
{ icon: '🗑', label: 'Eliminar y cerrar hueco', hint: '⇧Supr', danger: true,
onSelect: () => deleteClip(clip.id, { ripple: true }) },
);
openContextMenu(e.clientX, e.clientY, items);
}

// ===================================================================
// DRAG / TRIM DE CLIPS
// -------------------------------------------------------------------
// MODOS DE MOVIMIENTO:
//   move   → el clip sigue al puntero CRUZANDO otros clips (fantasma).
//            Al soltar: cabe en el hueco → se coloca; no cabe → se hace
//            sitio empujando los siguientes. El hueco origen se conserva.
//   ripple → igual, pero además cierra el hueco de origen (duración total
//            constante).
//   swap   → si sueltas sobre otro clip, se intercambian las posiciones;
//            si sueltas en un hueco, se comporta como 'move'.
// TRIM: sin cambios (izquierdo limitado por el anterior; derecho limitado
//       por la duración real del vídeo o por el siguiente clip; las
//       imágenes tienen duración Infinity y pueden alargarse sin límite).
// ===================================================================
function onClipMouseDown(e) {
if (e.button !== 0) return;
const clipEl = e.currentTarget;
const clipId = clipEl.dataset.id;
const clip = state.clips.find(c => c.id === clipId);
if (!clip) return;

// --- intercambio armado por menú contextual: clic en el destino ---
if (state.swapPickId != null) {
e.preventDefault();
focusTimeline();
if (state.swapPickId === clipId) { cancelSwapPick(); return; }
const source = state.clips.find(c => c.id === state.swapPickId);
state.swapPickId = null;
if (!source) { renderTimeline(); return; }
if (state.playing) togglePlay();
pushUndo();
swapClips(source, clip);
afterEdit(`🔁 «${source.name}» y «${clip.name}» intercambiados`, '🔁');
return;
}

const isLeft  = e.target.dataset.handle === 'left';
const isRight = e.target.dataset.handle === 'right';
const rect = clipEl.getBoundingClientRect();

state.activeClipId = clipId;
state.dragging = {
clipId,
mode: isLeft ? 'trim-left' : isRight ? 'trim-right' : state.moveMode,
startX: e.clientX,
origIn: clip.inPoint,
origOut: clip.outPoint,
origStart: clip.timelineStart,
// offset (s) del punto agarrado dentro del clip → el clip no "salta"
grabOffset: Math.max(0, Math.min(clipDur(clip), (e.clientX - rect.left) / state.pxPerSec)),
undoPushed: false,
moved: false,
plan: null,
swapTargetId: null,
};
if (state.playing) togglePlay();
focusTimeline();
renderTimeline();
document.addEventListener('mousemove', onMouseMove);
document.addEventListener('mouseup', onMouseUp);
e.preventDefault();
}

function onMouseMove(e) {
const d = state.dragging;
if (!d) return;
const clip = state.clips.find(c => c.id === d.clipId);
if (!clip) return;

const dx = e.clientX - d.startX;
if (!d.moved && Math.abs(dx) < 2) return; // umbral: clic ≠ arrastre

// Snapshot de undo ANTES de la primera mutación (patrón original).
if (!d.undoPushed) { pushUndo(); d.undoPushed = true; }
d.moved = true;

const dt = dx / state.pxPerSec;
const sorted = sortedClips();
const idx = sorted.findIndex(c => c.id === clip.id);
const prev = sorted[idx - 1];
const next = sorted[idx + 1];
const prevEnd = prev ? prev.timelineStart + clipDur(prev) : 0;
const nextStart = next ? next.timelineStart : Infinity;

// ---------------- TRIM (comportamiento original) ----------------
if (d.mode === 'trim-left') {
const minIn = Math.max(0, d.origIn + (prevEnd - d.origStart));
const maxIn = clip.outPoint - MIN_CLIP;
const nin = Math.max(minIn, Math.min(d.origIn + dt, maxIn));
clip.inPoint = nin;
clip.timelineStart = d.origStart + (nin - d.origIn);
setSnapTarget(null);
renderTimeline();
updateScrubber();
updatePlayhead();
hideDragAffordances();
return;
}
if (d.mode === 'trim-right') {
const limitByNext = clip.inPoint + (nextStart - clip.timelineStart);
const maxOut = Math.min(clip.duration, limitByNext);
const nout = Math.min(d.origOut + dt, maxOut);
clip.outPoint = Math.max(clip.inPoint + MIN_CLIP, nout);
setSnapTarget(null);
renderTimeline();
updateScrubber();
updatePlayhead();
hideDragAffordances();
return;
}

// ---------------- MOVIMIENTO LIBRE (cruza otros clips) ----------------
const dur = clipDur(clip);
const ns = Math.max(0, d.origStart + dt);
clip.timelineStart = ns; // posición "fantasma" en vivo (puede solapar)

if (d.mode === 'swap') {
// Clip bajo el puntero (no bajo el borde izquierdo del fantasma)
const pointerT = ns + d.grabOffset;
let target = null;
for (const c of state.clips) {
if (c.id === clip.id) continue;
if (pointerT >= c.timelineStart && pointerT < c.timelineStart + clipDur(c)) { target = c; break; }
}
d.swapTargetId = target ? target.id : null;
d.plan = null;
setSnapTarget(null);
renderTimeline();
renderDropGuide();
updateScrubber();
updatePlayhead();
showDragHint(e.clientX, e.clientY, target
? `🔁 Soltar para intercambiar con «${target.name}»`
: '🔁 Suelta sobre otro clip para intercambiar (o en un hueco para mover)');
return;
}

// --- move / ripple: planificar el destino en vivo ---
const snap = snapActive(e);
const plan = planInsertion(ns, dur, snap, clip.id);
d.plan = plan;
d.swapTargetId = null;

// Guía verde de "pegado" cuando el imán actúa sobre el borde anterior.
const glued = plan.type === 'place' && Math.abs(plan.start - prevEnd) < 1e-6 && prev != null;
setSnapTarget(glued ? prevEnd : null);

renderTimeline();
renderDropGuide();
updateScrubber();
updatePlayhead();

let hint;
if (plan.type === 'insert') {
hint = d.mode === 'ripple'
? '⏩ Soltar: inserta aquí (ripple, la duración total no cambia)'
: '⏩ Soltar: hace sitio aquí y desplaza los siguientes';
} else if (glued) {
hint = '🧲 Soltar: pegado al clip anterior (sin hueco)';
} else {
hint = d.mode === 'ripple' ? '⏩ Soltar: mover aquí (ripple)' : '🧲 Soltar: colocar aquí';
}
showDragHint(e.clientX, e.clientY, hint);
}

function onMouseUp(e) {
const d = state.dragging;
state.dragging = null;
hideDragAffordances();
setSnapTarget(null);
document.removeEventListener('mousemove', onMouseMove);
document.removeEventListener('mouseup', onMouseUp);
if (!d) return;

const clip = state.clips.find(c => c.id === d.clipId);
if (!clip) { render(); return; }

// --- clic sin arrastre: solo selección; restauramos por seguridad ---
if (!d.moved) {
clip.inPoint = d.origIn;
clip.outPoint = d.origOut;
clip.timelineStart = d.origStart;
render();
syncPreview();
return;
}

// --- trim: ya está aplicado en vivo; solo validar y repintar ---
if (d.mode === 'trim-left' || d.mode === 'trim-right') {
validateSelection();
render();
syncPreview();
return;
}

const snap = snapActive(e);
const dur = clipDur(clip);
const t = Math.max(0, d.origStart + (e.clientX - d.startX) / state.pxPerSec);

// Restauramos la posición original ANTES de planificar/aplicar.
clip.timelineStart = d.origStart;

// ---------------- SWAP ----------------
if (d.mode === 'swap') {
const pointerT = t + d.grabOffset;
let target = null;
for (const c of state.clips) {
if (c.id === clip.id) continue;
if (pointerT >= c.timelineStart && pointerT < c.timelineStart + clipDur(c)) { target = c; break; }
}
if (target) {
swapClips(clip, target);
afterEdit(`🔁 «${clip.name}» y «${target.name}» intercambiados`, '🔁');
return;
}
// Sin objetivo → se comporta como 'move' (caída en hueco).
}

// ---------------- RIPPE (insertar cerrando el hueco origen) ----------------
if (d.mode === 'ripple') {
const { origStart } = extractClip(clip);
// El destino se calculó en coordenadas originales: tras cerrar el
// hueco de origen, todo lo que estaba después se desplazó -dur.
let tt = t;
if (t >= origStart + dur - 1e-6) tt = t - dur;
else if (t > origStart) tt = origStart;
const plan = planInsertion(Math.max(0, tt), dur, snap, clip.id);
applyInsertion(clip, plan);
afterEdit(
plan.type === 'insert'
? '⏩ Clip reinsertado (ripple): sitio hecho en el destino'
: '⏩ Clip movido (ripple): hueco de origen cerrado',
'⏩'
);
return;
}

// ---------------- MOVE (conserva el hueco de origen) ----------------
const plan = planInsertion(t, dur, snap, clip.id);
if (plan.type === 'place') {
clip.timelineStart = plan.start;
const glued = Math.abs(plan.start - t) > 1e-6;
afterEdit(glued ? '🧲 Clip pegado sin hueco' : 'Clip movido a la nueva posición', '🧲');
} else {
state.clips = state.clips.filter(c => c.id !== clip.id);
applyInsertion(clip, plan);
afterEdit('⏩ No cabía en el hueco: se hizo sitio desplazando los siguientes', '⏩');
}
}

// Cancela un arrastre en curso (Escape / blur) restaurando el origen.
function cancelDrag() {
const d = state.dragging;
if (!d) return;
state.dragging = null;
document.removeEventListener('mousemove', onMouseMove);
document.removeEventListener('mouseup', onMouseUp);
hideDragAffordances();
setSnapTarget(null);
const clip = state.clips.find(c => c.id === d.clipId);
if (clip) {
clip.inPoint = d.origIn;
clip.outPoint = d.origOut;
clip.timelineStart = d.origStart;
}
render();
syncPreview();
}

// Cierre común de edición: validar, repintar, sincronizar y avisar.
function afterEdit(msg, icon = '🧲') {
validateSelection();
render();
syncPreview();
notify(msg, { icon, actionLabel: 'Deshacer', onAction: undo });
}