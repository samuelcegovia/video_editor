// Editor de Video · Copyright (C) 2026 Samuel A. Cegovia C.
// SPDX-License-Identifier: GPL-3.0-only
// Licencia: GNU GPLv3 + término adicional de atribución §7(b) → ver LICENSE

// ===================================================================
// MÓDULO: BIBLIOTECA DE MEDIOS (vídeo + imagen)
// -------------------------------------------------------------------
// Responsabilidades:
//   · Pintar el panel lateral con los medios subidos.
//   · Subir archivos a export.php (acción upload) y guardar metadatos.
//   · Crear clips en la timeline (clic o arrastrar desde la biblioteca).
//   · Drag & drop biblioteca → timeline en CUALQUIER posición:
//     si el hueco es menor que el clip, se hace sitio desplazando los
//     siguientes (antes se expulsaba siempre al final de la timeline).
//   · Menú contextual (clic derecho) con añadir / eliminar.
//
// Depende de: app.js, timeline.js, player.js, export.js y context.js.
// NO ejecuta código en el top-level: todo se registra en initLibrary().
// ===================================================================
import {
state, els, uid, escapeHtml, fmtTime, totalDuration, findFreePosition,
notify, pushUndo, undo
} from '../app.js';
import { render, validateSelection, insertClipAtTime } from './timeline.js';
import { togglePlay, syncPreview, resetPreview } from './player.js';
import { getAspectFor } from './export.js';
import { openContextMenu } from './context.js';

// Duración por defecto de una imagen al entrar en la timeline.
export const IMAGE_DEFAULT_SECONDS = 5;

// ===================================================================
// REGISTRO DE EVENTOS
// ===================================================================
export function initLibrary() {
// --- selección de archivos (vídeo o imagen) ---
els.fileInput.addEventListener('change', async (e) => {
const files = Array.from(e.target.files);
e.target.value = '';
for (const f of files) await handleUpload(f);
});

// --- drag & drop desde la biblioteca hacia la timeline ---
els.timelineWrap.addEventListener('dragover', (e) => {
if (!state.draggingMediaId) return;
e.preventDefault();
try { e.dataTransfer.dropEffect = 'copy'; } catch (_) {}
els.timelineWrap.classList.add('drag-over');
});

els.timelineWrap.addEventListener('drop', (e) => {
if (!state.draggingMediaId) return;
e.preventDefault();
els.timelineWrap.classList.remove('drag-over');
const mediaId = state.draggingMediaId;
state.draggingMediaId = null;
const media = state.library.find(m => m.id === mediaId);
if (!media) return;
const trackRect = els.track.getBoundingClientRect();
const x = e.clientX - trackRect.left;
const desiredStart = Math.max(0, x / state.pxPerSec);
// Alt al soltar = sin imán (colocación libre exacta).
addClipFromMedia(media, desiredStart, { snap: !e.altKey });
});
}

// ===================================================================
// RENDER DE LA BIBLIOTECA
// ===================================================================
export function renderLibrary() {
els.library.innerHTML = '';
if (state.library.length === 0) {
const empty = document.createElement('div');
empty.className = 'library-empty';
empty.innerHTML = 'Añade vídeos o imágenes con el botón superior.<br>Luego <b>arrástralos</b> a la línea de tiempo.';
els.library.appendChild(empty);
}
for (const media of state.library) {
const isImage = media.type === 'image';
const item = document.createElement('div');
item.className = 'library-item' + (isImage ? ' image' : '');
item.draggable = true;
item.dataset.mediaId = media.id;
item.title = `${media.name}\n` + (isImage
? `Imagen · ${IMAGE_DEFAULT_SECONDS} s por defecto al añadir (ajusta con los bordes)`
: 'Arrastra a la timeline (clic = añadir al final, clic derecho = menú)');

const thumb = document.createElement('div');
thumb.className = 'library-thumb';
if (media.thumb) thumb.style.backgroundImage = `url(${media.thumb})`;
item.appendChild(thumb);

const info = document.createElement('div');
info.className = 'library-info';
const name = document.createElement('div');
name.className = 'library-name';
name.textContent = media.name;
const dur = document.createElement('div');
dur.className = 'library-duration';
dur.textContent = isImage
? `🖼 Imagen · ${fmtTime(media.duration || IMAGE_DEFAULT_SECONDS)} por defecto`
: fmtTime(media.duration);
info.appendChild(name);
info.appendChild(dur);
item.appendChild(info);

item.addEventListener('dragstart', (e) => {
state.draggingMediaId = media.id;
item.classList.add('dragging');
try {
e.dataTransfer.setData('text/plain', media.id);
e.dataTransfer.effectAllowed = 'copy';
} catch (_) {}
});
item.addEventListener('dragend', () => {
state.draggingMediaId = null;
item.classList.remove('dragging');
els.timelineWrap.classList.remove('drag-over');
});
item.addEventListener('click', () => {
addClipFromMedia(media);
});

// Menú contextual del medio (clic derecho)
item.addEventListener('contextmenu', (e) => {
e.preventDefault();
e.stopPropagation();
openContextMenu(e.clientX, e.clientY, [
{ icon: '➕', label: 'Añadir al final de la timeline', onSelect: () => addClipFromMedia(media) },
{ separator: true },
{ icon: '🗑', label: 'Eliminar de la biblioteca y de la timeline', danger: true,
onSelect: () => deleteMedia(media.id) },
]);
});

els.library.appendChild(item);
}
els.libraryCount.textContent = state.library.length;
}

// ===================================================================
// ELIMINAR MEDIO DE LA BIBLIOTECA (+ SUS CLIPS EN LA TIMELINE)
// ===================================================================
function deleteMedia(id) {
const media = state.library.find(m => m.id === id);
if (!media) return;
if (state.playing) togglePlay();
pushUndo();
const removedClips = state.clips.filter(c => c.mediaId === id).length;
state.clips   = state.clips.filter(c => c.mediaId !== id);
state.library = state.library.filter(m => m.id !== id);
if (state.activeClipId && !state.clips.some(c => c.id === state.activeClipId)) {
state.activeClipId = null;
}
if (state.draggingMediaId === id) state.draggingMediaId = null;
state.playhead = Math.min(state.playhead, totalDuration());
resetPreview();
validateSelection();
renderLibrary();
render();
syncPreview();
notify(
`«${media.name}» eliminado de la biblioteca` +
(removedClips ? ` y ${removedClips} clip(s) de la línea de tiempo` : ''),
{ icon: '🗑', actionLabel: 'Deshacer', onAction: undo }
);
}

// ===================================================================
// SUBIDA DE ARCHIVOS (vídeo o imagen; el servidor decide el tipo)
// ===================================================================
async function handleUpload(file) {
const tempItem = document.createElement('div');
tempItem.className = 'library-item loading';
tempItem.innerHTML = `
<div class="library-thumb"></div>
<div class="library-info">
<div class="library-name">${escapeHtml(file.name)}</div>
<div class="library-duration">Procesando…</div>
</div>
`;
els.library.querySelector('.library-empty')?.remove();
els.library.appendChild(tempItem);

try {
const form = new FormData();
form.append('video', file);
const res = await fetch('export.php?action=upload', { method: 'POST', body: form });
const text = await res.text();
let data;
try { data = JSON.parse(text); }
catch { throw new Error('Respuesta inválida del servidor: ' + text.slice(0, 200)); }
if (!data.ok) throw new Error(data.error || 'Error de subida');

const media = {
id: uid(),
name: file.name,
type: data.type || 'video',
src: data.proxyUrl || data.url,
file: data.path,
duration: data.duration,
thumb: data.thumb,
};
state.library.push(media);
tempItem.remove();
renderLibrary();
} catch (err) {
console.error('[upload]', err);
tempItem.remove();
if (state.library.length === 0) renderLibrary();
alert('Error subiendo ' + file.name + ': ' + err.message);
}
}

// ===================================================================
// AÑADIR CLIP A LA TIMELINE
// -------------------------------------------------------------------
// · desiredStart === null  → clic en la biblioteca: añade al final.
// · desiredStart con valor → drop en la timeline: se inserta EN ESE
//   PUNTO. Si el hueco es menor que la duración del clip, los clips
//   siguientes se desplazan a la derecha para hacer sitio (nunca se
//   expulsa al final ni se solapa).
// · Vídeo: duración real. Imagen: 5 s (clip.duration = Infinity).
// ===================================================================
export function addClipFromMedia(media, desiredStart = null, opts = {}) {
const isImage = media.type === 'image';
const dur = Math.max(0.1, isImage
? (media.duration || IMAGE_DEFAULT_SECONDS)
: (media.duration || 0));

const clip = {
id: uid(),
mediaId: media.id,
name: media.name,
type: isImage ? 'image' : 'video',
src: media.src,
file: media.file,
duration: isImage ? Infinity : media.duration,
inPoint: 0,
outPoint: dur,
timelineStart: 0,
thumb: media.thumb,
};

pushUndo();

let plan = null;
if (desiredStart === null) {
// Añadir al final (comportamiento del clic rápido).
clip.timelineStart = findFreePosition(totalDuration(), dur);
state.clips.push(clip);
} else {
// Insertar en el punto soltado (hace sitio si no cabe).
const snap = opts.snap !== false && state.snapEnabled;
plan = insertClipAtTime(clip, desiredStart, snap);
}

state.activeClipId = clip.id;
validateSelection();
render();
syncPreview();

if (plan && plan.type === 'insert') {
notify('⏩ Medio insertado en el punto indicado: los clips siguientes se desplazaron', {
icon: '⏩', actionLabel: 'Deshacer', onAction: undo,
});
} else if (plan && Math.abs(plan.start - desiredStart) > 1e-6) {
notify('Imán: clip pegado sin hueco', { icon: '🧲', duration: 1600 });
} else if (isImage) {
notify(`Imagen añadida: ${IMAGE_DEFAULT_SECONDS} s por defecto (alarga o acorta con los bordes)`,
{ icon: '🖼', duration: 2600 });
}

// Detección previa del aspecto en segundo plano (vídeo o imagen)
if (!Object.prototype.hasOwnProperty.call(state.aspectCache, media.src)) {
getAspectFor(media.src, media.type).catch(() => {});
}
return clip;
}