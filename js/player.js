// Editor de Video · Copyright (C) 2026 Samuel A. Cegovia C.
// SPDX-License-Identifier: GPL-3.0-only
// Licencia: GNU GPLv3 + término adicional de atribución §7(b) → ver LICENSE
// 
// ===================================================================
// MÓDULO: PREVISUALIZACIÓN Y REPRODUCCIÓN (vídeo + imagen)
// -------------------------------------------------------------------
// Responsabilidades:
//   · Sincronizar el <video> (o el <img>) con el playhead de la timeline.
//   · Reproducción continua clip a clip (con huecos y fragmento).
//   · Los clips de IMAGEN avanzan por reloj de pared (contenido estático).
//   · Scrubber, etiqueta de tiempo y botones play / stop.
//   · Fallback cuando el navegador no puede decodificar el códec.
//
// Depende de: app.js (núcleo) y timeline.js (posición del playhead).
// NO ejecuta código en el top-level: todo se registra en initPlayer().
// ===================================================================
import {
  state, els, fmtTime, totalDuration, findClipAt, playbackStart, playbackEnd
} from '../app.js';
import { updatePlayhead } from './timeline.js';

// Clip actualmente cargado en el preview (vídeo o imagen).
let previewClip = null;

// ===================================================================
// REGISTRO DE EVENTOS
// ===================================================================
export function initPlayer() {
  els.playBtn.addEventListener('click', togglePlay);

  els.stopBtn.addEventListener('click', () => {
    if (state.playing) togglePlay();
    state.playhead = playbackStart();
    updateScrubber();
    updatePlayhead();
    syncPreview();
  });

  els.scrubber.addEventListener('input', () => {
    if (state.selection) {
      const { start, duration } = state.selection;
      state.playhead = start + (parseInt(els.scrubber.value) / 1000) * duration;
    } else {
      const total = totalDuration();
      state.playhead = (parseInt(els.scrubber.value) / 1000) * total;
    }
    updateScrubber();
    updatePlayhead();
    syncPreview();
  });

  // --- fallback del reproductor (solo para clips de vídeo) ---
  els.previewVideo.addEventListener('error', () => {
    if (state.clips.length > 0 && !state.playing &&
        (!previewClip || previewClip.type !== 'image')) {
      els.previewEmpty.style.display = 'flex';
      els.previewEmpty.textContent =
        'No se puede previsualizar (el navegador bloqueó el códec). Puedes editar usando la línea de tiempo.';
    }
  });
}

// ===================================================================
// SCRUBBER / ETIQUETA DE TIEMPO
// ===================================================================
export function updateScrubber() {
  if (state.selection) {
    const { start, duration } = state.selection;
    const rel = duration > 0 ? (state.playhead - start) / duration : 0;
    els.scrubber.value = Math.round(Math.max(0, Math.min(1, rel)) * 1000);
    els.timeLabel.textContent =
      `${fmtTime(state.playhead - start)} / ${fmtTime(duration)} (fragmento)`;
  } else {
    const total = totalDuration();
    const max = Math.max(total, 0.001);
    els.scrubber.value = Math.round((state.playhead / max) * 1000);
    els.timeLabel.textContent = `${fmtTime(state.playhead)} / ${fmtTime(total)}`;
  }
}

// ===================================================================
// PREVISUALIZACIÓN
// -------------------------------------------------------------------
// · Clip de vídeo → <video> visible, <img> oculto.
// · Clip de imagen → <img> visible, <video> oculto y descargado.
// · Hueco / vacío  → se oculta la imagen y se limpia el vídeo (si pausado).
// ===================================================================
export function syncPreview() {
  const clip = findClipAt(state.playhead);

  if (!clip) {
    previewClip = null;
    if (els.previewImage) els.previewImage.hidden = true;
    if (!state.playing) {
      els.previewVideo.removeAttribute('src');
      els.previewVideo.load();
      els.previewVideo.style.display = '';
      if (state.clips.length === 0) {
        els.previewEmpty.style.display = 'flex';
        els.previewEmpty.textContent = 'Arrastra un vídeo o una imagen a la línea de tiempo';
      }
    }
    return;
  }

  els.previewEmpty.style.display = 'none';

  // --- CLIP DE IMAGEN ---
  if (clip.type === 'image') {
    if (!els.previewVideo.paused) els.previewVideo.pause();
    if (previewClip !== clip) {
      previewClip = clip;
      els.previewVideo.removeAttribute('src');
      els.previewVideo.load();
      els.previewImage.src = clip.src;
    }
    els.previewImage.hidden = false;
    els.previewVideo.style.display = 'none';
    return;
  }

  // --- CLIP DE VÍDEO ---
  els.previewImage.hidden = true;
  els.previewVideo.style.display = '';
  if (previewClip !== clip) {
    previewClip = clip;
    els.previewVideo.src = clip.src;
    els.previewVideo.addEventListener('loadedmetadata', () => {
      const rel = clip.inPoint + (state.playhead - clip.timelineStart);
      els.previewVideo.currentTime = Math.max(0, rel);
    }, { once: true });
    return;
  }
  const rel = clip.inPoint + (state.playhead - clip.timelineStart);
  if (els.previewVideo.readyState >= 1) {
    els.previewVideo.currentTime = Math.max(0, rel);
  }
}

// Limpia el preview (usado al borrar clips / nuevo proyecto / limpieza).
export function resetPreview() {
  previewClip = null;
  if (els.previewImage) els.previewImage.hidden = true;
  els.previewVideo.style.display = '';
  els.previewVideo.removeAttribute('src');
  els.previewVideo.load();
}

// ===================================================================
// REPRODUCCIÓN
// ===================================================================
export function togglePlay() {
  if (state.playing) {
    state.playing = false;
    els.previewVideo.pause();
    els.playBtn.textContent = '▶';
  } else {
    if (totalDuration() === 0) return;
    const startT = playbackStart();
    const endT = playbackEnd();
    if (state.playhead >= endT - 0.01 || state.playhead < startT) {
      state.playhead = startT;
    }
    state.playing = true;
    els.playBtn.textContent = '⏸';
    playLoop();
  }
}

async function playLoop() {
  while (state.playing) {
    const endT = playbackEnd();
    const clip = findClipAt(state.playhead);

    // --- hueco sin vídeo: avanzamos el playhead manualmente ---
    if (!clip) {
      state.playhead += 0.05;
      if (state.playhead >= endT) {
        state.playhead = endT;
        updateScrubber();
        updatePlayhead();
        togglePlay();
        break;
      }
      syncPreview();
      updateScrubber();
      updatePlayhead();
      await new Promise(r => setTimeout(r, 50));
      continue;
    }

    let videoReady = false;

    if (clip.type === 'image') {
      // --- CLIP DE IMAGEN: mostramos el <img> y avanzamos por reloj ---
      syncPreview();
      videoReady = false;
    } else {
      // --- CLIP DE VÍDEO: cargar si aún no está en el <video> ---
      els.previewImage.hidden = true;
      els.previewVideo.style.display = '';
      els.previewEmpty.style.display = 'none';
      if (previewClip !== clip) {
        previewClip = clip;
        els.previewVideo.src = clip.src;
        videoReady = await new Promise(r => {
          if (els.previewVideo.readyState >= 1) return r(true);
          const done = (success) => {
            els.previewVideo.removeEventListener('loadedmetadata', onMeta);
            els.previewVideo.removeEventListener('error', onErr);
            r(success);
          };
          const onMeta = () => done(true);
          const onErr  = () => done(false);
          els.previewVideo.addEventListener('loadedmetadata', onMeta);
          els.previewVideo.addEventListener('error', onErr);
          setTimeout(() => done(false), 2000);
        });
      } else {
        videoReady = els.previewVideo.readyState >= 1 && !els.previewVideo.error;
      }
    }

    const startTime = performance.now();
    const startPlayhead = state.playhead;

    if (videoReady) {
      const rel = clip.inPoint + (state.playhead - clip.timelineStart);
      if (Math.abs(els.previewVideo.currentTime - rel) > 0.3) {
        els.previewVideo.currentTime = Math.max(0, rel);
      }
      els.previewVideo.play().catch(() => { videoReady = false; });
    }

    // --- bucle de seguimiento del clip actual ---
    await new Promise(resolve => {
      const check = () => {
        if (!state.playing) return resolve();
        const curEnd = playbackEnd();
        if (videoReady && !els.previewVideo.paused) {
          const t = els.previewVideo.currentTime;
          const ph = clip.timelineStart + (t - clip.inPoint);
          if (ph >= curEnd) {
            state.playhead = curEnd;
            return resolve();
          }
          if (t >= clip.outPoint - 0.05 || els.previewVideo.ended) return resolve();
          state.playhead = ph;
        } else {
          // Imagen o vídeo no reproducible: avanzamos por reloj de pared
          const elapsed = (performance.now() - startTime) / 1000;
          state.playhead = startPlayhead + elapsed;
          const maxT = Math.min(
            clip.timelineStart + (clip.outPoint - clip.inPoint),
            curEnd
          );
          if (state.playhead >= maxT - 0.05) {
            state.playhead = maxT;
            return resolve();
          }
        }
        updateScrubber();
        updatePlayhead();
        requestAnimationFrame(check);
      };
      check();
    });

    if (videoReady) els.previewVideo.pause();
    if (!state.playing) break;

    // --- salto al siguiente clip o fin de la reproducción ---
    const finalEnd = playbackEnd();
    const clipEnd = clip.timelineStart + (clip.outPoint - clip.inPoint);
    if (state.playhead >= finalEnd - 0.001) {
      state.playhead = finalEnd;
      updateScrubber();
      updatePlayhead();
      togglePlay();
      break;
    }
    state.playhead = clipEnd + 0.001;
    if (state.playhead >= finalEnd - 0.001) {
      state.playhead = finalEnd;
      updateScrubber();
      updatePlayhead();
      togglePlay();
      break;
    }
  }
}