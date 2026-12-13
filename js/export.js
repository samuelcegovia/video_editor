// Editor de Video · Copyright (C) 2026 Samuel A. Cegovia C.
// SPDX-License-Identifier: GPL-3.0-only
// Licencia: GNU GPLv3 + término adicional de atribución §7(b) → ver LICENSE

// ===================================================================
// MÓDULO: EXPORTACIÓN
// -------------------------------------------------------------------
// Responsabilidades:
//   · Detectar la relación de aspecto del primer clip (vídeo o imagen).
//   · Ofrecer resoluciones coherentes con ese aspecto.
//   · Recortar los clips al fragmento seleccionado antes de exportar.
//   · Modal de exportación + polling de progreso contra export.php.
//
// NOVEDAD: los clips llevan 'type' ('video' | 'image') para que el
// backend sepa cuándo usar -loop 1 + audio silencioso.
//
// Depende de: app.js (núcleo) y player.js (pausar antes de exportar).
// NO ejecuta código en el top-level: todo se registra en initExport().
// ===================================================================
import { state, els } from '../app.js';
import { togglePlay } from './player.js';

// Extensiones de imagen (el backend normaliza a PNG, pero cubrimos todas).
const IMAGE_RE = /\.(jpe?g|png|webp|gif|bmp|avif)$/i;

// ===================================================================
// REGISTRO DE EVENTOS
// ===================================================================
export function initExport() {
  // --- abrir modal ---
  els.exportBtn.addEventListener('click', async () => {
    if (state.clips.length === 0) return alert('Añade al menos un vídeo o imagen a la línea de tiempo');
    if (state.playing) togglePlay();
    els.exportProgress.hidden = true;
    els.confirmExport.disabled = true;
    els.exportModal.classList.add('open');
    try {
      await prepareExportOptions();
    } catch (err) {
      console.warn('No se pudo detectar el aspecto:', err);
    }
    els.confirmExport.disabled = false;
  });

  // --- cancelar ---
  els.cancelExport.addEventListener('click', () => els.exportModal.classList.remove('open'));

  // --- confirmar exportación ---
  els.confirmExport.addEventListener('click', async () => {
    const clips = getExportClips();
    if (clips.length === 0) {
      els.exportProgress.hidden = false;
      els.progressText.textContent = '❌ La selección actual no contiene fragmentos de video';
      return;
    }
    const payload = {
      clips,
      settings: {
        resolution: els.optResolution.value,
        crf: parseInt(els.optQuality.value),
        fps: parseInt(els.optFps.value),
        audioBitrate: els.optAudio.value,
      },
    };
    els.confirmExport.disabled = true;
    els.exportProgress.hidden = false;
    els.progressFill.style.width = '0%';
    els.progressText.textContent = 'Enviando al servidor…';

    try {
      const res = await fetch('export.php?action=export', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const txt = await res.text();
      let data;
      try { data = JSON.parse(txt); }
      catch { throw new Error('Respuesta inválida: ' + txt.slice(0, 200)); }
      if (!data.ok) throw new Error(data.error || 'Error de exportación');

      let done = false;
      while (!done) {
        await new Promise(r => setTimeout(r, 1000));
        const p = await fetch('export.php?action=progress&job=' + encodeURIComponent(data.job))
          .then(r => r.json());
        if (p.error && p.done) throw new Error(p.error);
        els.progressFill.style.width = (p.progress * 100).toFixed(1) + '%';
        els.progressText.textContent = p.status;
        if (p.done) {
          done = true;
          if (p.url) {
            els.progressFill.style.width = '100%';
            els.progressText.innerHTML =
              `✅ Listo. <a href="${p.url}" download target="_blank">Descargar MP4</a>`;
            window.open(p.url, '_blank');
          }
        }
      }
    } catch (err) {
      console.error('[export]', err);
      els.progressText.textContent = '❌ Error: ' + err.message;
    } finally {
      els.confirmExport.disabled = false;
    }
  });
}

// ===================================================================
// DETECCIÓN DE ASPECTO (vídeo con <video>, imagen con Image)
// ===================================================================
function getVideoDimensions(src) {
  return new Promise((resolve) => {
    const v = document.createElement('video');
    v.preload = 'metadata';
    v.muted = true;
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      try { v.removeAttribute('src'); v.load(); } catch (_) {}
      resolve(result);
    };
    v.onloadedmetadata = () => {
      if (v.videoWidth && v.videoHeight) finish({ w: v.videoWidth, h: v.videoHeight });
      else finish(null);
    };
    v.onerror = () => finish(null);
    v.src = src;
    setTimeout(() => finish(null), 5000);
  });
}

// NUEVO: dimensiones de una imagen (naturalWidth / naturalHeight).
function getImageDimensions(src) {
  return new Promise((resolve) => {
    const img = new Image();
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      resolve(result);
    };
    img.onload = () => {
      if (img.naturalWidth && img.naturalHeight) finish({ w: img.naturalWidth, h: img.naturalHeight });
      else finish(null);
    };
    img.onerror = () => finish(null);
    img.src = src;
    setTimeout(() => finish(null), 5000);
  });
}

// Exportada también para la precarga en segundo plano desde library.js.
// Acepta el type del medio ('image' | 'video'); si no, decide por extensión.
export async function getAspectFor(src, type) {
  if (Object.prototype.hasOwnProperty.call(state.aspectCache, src)) {
    return state.aspectCache[src];
  }
  const isImage = type === 'image' || IMAGE_RE.test(src);
  const dims = isImage ? await getImageDimensions(src) : await getVideoDimensions(src);
  const a = dims && dims.h ? dims.w / dims.h : null;
  state.aspectCache[src] = a;
  return a;
}

// ===================================================================
// OPCIONES DE RESOLUCIÓN SEGÚN EL ASPECTO
// ===================================================================
function populateResolutionOptions(aspect) {
  const sel = els.optResolution;
  const currentVal = sel.value;
  let options;

  if (!aspect || Math.abs(aspect - 16 / 9) < 0.06) {
    options = [
      { v: '854x480',   l: '854×480 (480p 16:9)' },
      { v: '1280x720',  l: '1280×720 (720p 16:9)' },
      { v: '1920x1080', l: '1920×1080 (1080p 16:9)' },
      { v: '2560x1440', l: '2560×1440 (1440p 16:9)' },
      { v: '3840x2160', l: '3840×2160 (4K 16:9)' },
    ];
  } else if (Math.abs(aspect - 9 / 16) < 0.06) {
    options = [
      { v: '480x854',   l: '480×854 (480p 9:16)' },
      { v: '720x1280',  l: '720×1280 (720p 9:16)' },
      { v: '1080x1920', l: '1080×1920 (1080p 9:16)' },
      { v: '1440x2560', l: '1440×2560 (1440p 9:16)' },
      { v: '2160x3840', l: '2160×3840 (4K 9:16)' },
    ];
  } else if (Math.abs(aspect - 1) < 0.06) {
    options = [
      { v: '480x480',   l: '480×480 (1:1)' },
      { v: '720x720',   l: '720×720 (1:1)' },
      { v: '1080x1080', l: '1080×1080 (1:1)' },
      { v: '1440x1440', l: '1440×1440 (1:1)' },
    ];
  } else if (Math.abs(aspect - 4 / 3) < 0.06) {
    options = [
      { v: '640x480',   l: '640×480 (4:3)' },
      { v: '960x720',   l: '960×720 (4:3)' },
      { v: '1440x1080', l: '1440×1080 (4:3)' },
      { v: '1920x1440', l: '1920×1440 (4:3)' },
    ];
  } else {
    const heights = [480, 720, 1080, 1440, 2160];
    options = heights.map(h => {
      let w = Math.round(h * aspect);
      if (w % 2) w += 1;
      const hh = h % 2 ? h + 1 : h;
      return { v: `${w}x${hh}`, l: `${w}×${hh} (${aspect.toFixed(2)}:1)` };
    });
  }

  sel.innerHTML = '';
  for (const o of options) {
    const opt = document.createElement('option');
    opt.value = o.v;
    opt.textContent = o.l;
    sel.appendChild(opt);
  }
  const valid = options.find(o => o.v === currentVal);
  if (valid) {
    sel.value = currentVal;
  } else {
    sel.value = options[1]?.v || options[0].v;
  }
}

async function prepareExportOptions() {
  const first = state.clips.slice().sort((a, b) => a.timelineStart - b.timelineStart)[0];
  let aspect = null;
  if (first) aspect = await getAspectFor(first.src, first.type);
  state.aspect = aspect;
  populateResolutionOptions(aspect);
}

// ===================================================================
// RECORTE POR SELECCIÓN PARA EXPORTAR
// -------------------------------------------------------------------
// Incluimos 'type' en cada clip para que export.php distinga imágenes.
// ===================================================================
function getExportClips() {
  if (!state.selection) {
    return state.clips.map(c => ({
      file: c.file,
      type: c.type || 'video',
      inPoint: c.inPoint,
      outPoint: c.outPoint,
      timelineStart: c.timelineStart,
    }));
  }
  const selStart = state.selection.start;
  const selEnd = selStart + state.selection.duration;
  const result = [];
  for (const c of state.clips) {
    const clipStart = c.timelineStart;
    const clipEnd = clipStart + (c.outPoint - c.inPoint);
    const ovStart = Math.max(clipStart, selStart);
    const ovEnd = Math.min(clipEnd, selEnd);
    if (ovEnd - ovStart < 0.02) continue;
    const trimStart = ovStart - clipStart;
    const newIn = c.inPoint + trimStart;
    const newOut = newIn + (ovEnd - ovStart);
    const newStart = ovStart - selStart;
    result.push({
      file: c.file,
      type: c.type || 'video',
      inPoint: newIn,
      outPoint: newOut,
      timelineStart: newStart,
    });
  }
  return result;
}