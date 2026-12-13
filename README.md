# 🎬 Editor de Video

> Editor de vídeo web **ligero y sin dependencias JS**: línea de tiempo con
> drag & drop, recorte, modos de movimiento (mover / ripple / intercambiar),
> imán de clips y exportación **MP4 con FFmpeg nativo** en segundo plano.
> Frontend en JavaScript vanilla (ES Modules) + backend PHP.

[![License: GPL v3](https://img.shields.io/badge/License-GPLv3%20%2B%20atribuci%C3%B3n-blue.svg)](LICENSE)
![PHP](https://img.shields.io/badge/PHP-%E2%89%A5%208.1-777BB4?logo=php&logoColor=white)
![FFmpeg](https://img.shields.io/badge/FFmpeg-requerido-007808?logo=ffmpeg&logoColor=white)
![JS](https://img.shields.io/badge/JS-vanilla%20ES%20Modules-F7DF1E?logo=javascript&logoColor=black)

**Proyecto Original creado por Samuel A. Cegovia C.** · 2026 ·
📧 [samuel.cegovia@gmail.com](mailto:samuel.cegovia@gmail.com)

---

## 📸 Capturas

| Vista general del editor | Línea de tiempo con clips |
|:---:|:---:|
| ![Vista general](capturas/captura1.png) | ![Línea de tiempo](capturas/captura2.png) |

| Exportación MP4 con FFmpeg | Modos de movimiento y fragmento |
|:---:|:---:|
| ![Exportación MP4](capturas/captura3.png) | ![Modos de movimiento](capturas/captura4.png) |

## ✨ Características

- **Biblioteca de medios**: vídeos (`.mp4 .mov .mkv .webm .avi .m4v .ogv .ts .mts`)
  e imágenes (`.jpg .png .webp .gif .bmp .avif`).
- **Subida inteligente**: miniatura automática + *proxy* H.264 ligero para
  previsualización fluida; las imágenes se normalizan a PNG estático.
- **Línea de tiempo profesional**:
  - Zoom logarítmico (0.5–300 px/s), `Ctrl+rueda` anclado al puntero, `F` encuadra.
  - Drag & drop en **cualquier posición**; si no cabe, se hace sitio.
  - **3 modos de movimiento** (teclas `1/2/3`): 🧲 Mover · ⏩ Insertar (ripple) · 🔁 Intercambiar.
  - **Imán ≤ 3 s** (mantén `Alt` para ignorarlo) + botón «Cerrar todos los huecos».
  - Trim con los bordes, dividir en el cursor (`S`), eliminar (`Supr` / `⇧Supr` ripple).
  - Imágenes: 5 s por defecto, alargables sin límite.
  - Guía de destino y etiqueta flotante que explican qué pasará al soltar.
- **Selección de fragmento** (5 s … 10 min) con overlay arrastrable; la
  exportación recorta automáticamente a la selección.
- **Previsualización sincronizada** de vídeo e imagen, con reproducción
  continua (incluye huecos en negro).
- **Exportación MP4 en segundo plano** con progreso real:
  - Resoluciones coherentes con el aspecto detectado (16:9, 9:16, 1:1, 4:3…).
  - Calidad CRF 18/23/28 · FPS 24/30/60 · audio 128/192/256 kbps.
  - Letterbox/pillarbox automático, huecos → negro, `+faststart` para streaming.
- **Calidad de vida**: deshacer (`Ctrl+Z`), menú contextual, toasts con acción
  «Deshacer», nuevo proyecto, limpieza del servidor con protección de
  exportaciones activas, modales **Tutorial** y **About**.
- UI oscura, responsive y respeta `prefers-reduced-motion` (equipos lentos).

## 📋 Requisitos

| Componente | Versión | Notas |
|---|---|---|
| PHP | ≥ 8.1 | Con `exec()` / `shell_exec()` habilitados |
| FFmpeg + ffprobe | cualquiera reciente | Deben estar en el `PATH` del servidor |
| Servidor web | Apache o Nginx | Apache: `mod_headers` activo (ver `.htaccess`) |
| Navegador | moderno | ES Modules (Chrome, Firefox, Edge, Safari) |

## 🚀 Instalación

```bash
# 1. Clonar en el document root de tu servidor
git clone https://github.com/samuelcegovia/video_editor.git
cd video_editor

# 2. Instalar FFmpeg (Ubuntu/Debian)
sudo apt update && sudo apt install -y ffmpeg

# 3. Permisos de escritura (el backend crea uploads/, outputs/ y jobs/ solo)
sudo chown -R www-data:www-data .
```

Abre `http://localhost/video_editor/` y listo. En **Nginx**, replica los
headers del `.htaccess` (necesarios para el worker opcional con
`SharedArrayBuffer`):

```nginx
add_header Cross-Origin-Opener-Policy "same-origin";
add_header Cross-Origin-Embedder-Policy "require-corp";
```

> 💡 Subidas grandes: ajusta `upload_max_filesize`, `post_max_size` y
> `max_execution_time` en tu `php.ini` según tus vídeos.

## ⌨️ Atajos de teclado

| Tecla | Acción |
|---|---|
| `Espacio` | Play / pausa |
| `S` | Dividir clip en el cursor rojo |
| `Supr` / `⇧Supr` | Eliminar clip / eliminar y cerrar hueco |
| `1` / `2` / `3` | Modo 🧲 Mover / ⏩ Insertar / 🔁 Intercambiar |
| `Ctrl+Z` | Deshacer |
| `+` / `−` / `F` | Zoom + / zoom − / encuadrar todo |
| `Ctrl+rueda` | Zoom anclado al puntero |
| `←` / `→` (`⇧` = ×5) | Mover cursor 1 s / 5 s |
| `Home` / `End` | Cursor al inicio / final |
| `Alt` al arrastrar | Colocar sin imán |
| `Esc` | Cancelar arrastre / intercambio / cerrar modal |

## 🗂 Estructura

```
├── index.html        # UI (modales Tutorial / About / Export / Cleanup)
├── style.css         # Tema oscuro completo
├── app.js            # Núcleo: estado, DOM, undo, toasts, modales info
├── js/
│   ├── library.js    # Biblioteca de medios y subida
│   ├── timeline.js   # Timeline, zoom, trim, modos, imán, selección
│   ├── player.js     # Preview y reproducción
│   ├── export.js     # Aspecto, resoluciones y exportación
│   └── context.js    # Menú contextual reutilizable
├── export.php        # Backend: upload / export / progress / cleanup
├── worker.js         # Worker opcional FFmpeg.wasm (futuras mejoras)
├── capturas/         # Capturas de pantalla (documentación / README)
├── uploads/          # Medios subidos (generado, fuera de git)
├── outputs/          # MP4 exportados (generado, fuera de git)
└── jobs/             # Trabajos/logs de exportación (generado, fuera de git)
```

## ⚠️ Nota de seguridad

Este editor está pensado para **uso local o en redes de confianza**:
`export.php` no incluye autenticación. Si lo expones a Internet, protégelo
antes (autenticación en el servidor, reglas de firewall, o un layer de
login propio) y evita que `uploads/`, `outputs/`, `jobs/` y `error.txt`
sean listables públicamente.

## 📜 Licencia

Este proyecto se distribuye bajo **GNU GPLv3** con un **término adicional
de atribución conforme a la sección 7(b)** (ver [LICENSE](LICENSE)):

- ✅ Puedes **descargar, usar, estudiar, modificar y redistribuir** el código
  (incluso comercialmente).
- 🔁 **Copyleft**: toda versión distribuida (original o modificada) debe
  seguir bajo GPLv3 y con el código fuente disponible. No puede cerrarse.
- ✍️ **Atribución obligatoria**: toda copia, versión modificada o proyecto
  derivado debe conservar, en el código y en los avisos legales visibles
  (p. ej. el diálogo «About»), el texto:
  > **«Proyecto Original creado por Samuel A. Cegovia C.»**
- 🤝 **Comparte tus mejoras**: la norma del proyecto es enviar los cambios
  al repositorio oficial (pull request) o al correo del autor. Consulta
  [CONTRIBUTING.md](CONTRIBUTING.md).

## 👤 Autor

**Samuel A. Cegovia C.** — desarrollo inicial 2026
📧 [samuel.cegovia@gmail.com](mailto:samuel.cegovia@gmail.com) ·
🐙 [@samuelcegovia](https://github.com/samuelcegovia)

Si este proyecto te resulta útil, ¡una ⭐ en el repositorio se agradece!