// ===================================================================
// Worker opcional con FFmpeg.wasm
// -------------------------------------------------------------------
// Se carga en segundo plano. NO es crítico para el editor:
//   - Las miniaturas las hace canvas (rápido, sin CDN).
//   - La exportación la hace PHP + FFmpeg nativo (mucho más rápido
//     y sin límite de memoria del navegador).
// Este worker queda listo para futuras mejoras (waveforms, previews
// con filtros, extracción precisa de frames, etc.).
// ===================================================================

// Editor de Video · Copyright (C) 2026 Samuel A. Cegovia C.
// SPDX-License-Identifier: GPL-3.0-only
// Licencia: GNU GPLv3 + término adicional de atribución §7(b) → ver LICENSE

let ffmpeg = null;
let loaded = false;

async function ensureLoaded() {
  if (loaded) return;
  const { FFmpeg } = await import('https://unpkg.com/@ffmpeg/ffmpeg@0.12.10/dist/esm/index.js');
  const { toBlobURL } = await import('https://unpkg.com/@ffmpeg/util@0.12.1/dist/esm/index.js');

  ffmpeg = new FFmpeg();
  ffmpeg.on('log', ({ message }) => self.postMessage({ type: 'log', message }));

  const base = 'https://unpkg.com/@ffmpeg/core@0.12.6/dist/esm';
  await ffmpeg.load({
    coreURL: await toBlobURL(`${base}/ffmpeg-core.js`, 'text/javascript'),
    wasmURL: await toBlobURL(`${base}/ffmpeg-core.wasm`, 'application/wasm'),
  });
  loaded = true;
}

self.onmessage = async (e) => {
  const { id, type, data } = e.data || {};
  try {
    if (type === 'init') {
      await ensureLoaded();
      self.postMessage({ id, type: 'ready' });
      return;
    }

    if (type === 'exec') {
      await ensureLoaded();
      await ffmpeg.exec(data.args);
      self.postMessage({ id, ok: true });
      return;
    }

    // Utilidad: extraer un frame como JPEG base64 (ejemplo de uso futuro)
    if (type === 'thumbnail') {
      await ensureLoaded();
      const { url, time = 0 } = data;
      const res = await fetch(url);
      const buf = new Uint8Array(await res.arrayBuffer());
      await ffmpeg.writeFile('in.mp4', buf);
      await ffmpeg.exec(['-ss', String(time), '-i', 'in.mp4', '-frames:v', '1', '-vf', 'scale=200:-1', 'out.jpg']);
      const out = await ffmpeg.readFile('out.jpg');
      await ffmpeg.deleteFile('in.mp4').catch(() => {});
      await ffmpeg.deleteFile('out.jpg').catch(() => {});
      const b64 = btoa(String.fromCharCode(...out));
      self.postMessage({ id, ok: true, data: 'data:image/jpeg;base64,' + b64 });
      return;
    }

    throw new Error('Comando desconocido: ' + type);
  } catch (err) {
    self.postMessage({ id, ok: false, error: err?.message || String(err) });
  }
};