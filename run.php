<?php
/**
 * Editor de Video · Copyright (C) 2026 Samuel A. Cegovia C.
 * SPDX-License-Identifier: GPL-3.0-only
 * Licencia: GNU GPLv3 + término adicional de atribución §7(b) → ver LICENSE
 *
 * Generador de documentación del proyecto (mejorado)
 *
 * - Escanea el proyecto y detecta las extensiones presentes
 * - Permite elegir (CLI o formulario web) qué extensiones INCLUIRÁN contenido
 * - SIEMPRE lista la ruta de todos los archivos no ignorados
 * - Incluye árbol de directorios al inicio (vendor/ colapsado en una línea)
 * - Binarios y no seleccionados: solo metadatos
 * - COMPOSER: vendor/ (o composer/) se lista completo pero SIN contenido,
 *   aunque la extensión esté seleccionada. composer.lock igual.
 * - Reconoce archivos de proyecto: LICENSE, README.md, CONTRIBUTING.md,
 *   .gitignore, .gitkeep, .htaccess, .editorconfig…
 * - Se omite a sí mismo automáticamente
 */
set_time_limit(0);
@ini_set('memory_limit', '512M');

// ============================================================
// CONFIGURACIÓN
// ============================================================

// null  => modo interactivo (CLI: prompt / web: formulario)
// array => lista fija de extensiones a incluir con contenido
// ej: ['php', 'js', 'css', 'sql', 'md', 'license', 'gitignore']
$CONFIG_INCLUDE_CONTENT = null;

// Directorios que se LISTAN (árbol colapsado + rutas con tamaño) pero
// cuyo contenido NUNCA se incluye. Pensado para Composer (vendor/).
// Aunque el usuario seleccione 'php' o 'all', estos archivos van sin contenido.
$CONFIG_LIST_ONLY_DIRS = ['vendor', 'composer'];

// Archivos concretos (basename, en minúsculas) que se listan sin contenido.
// Los lock de dependencias pueden pesar varios MB: mejor solo metadatos.
// Añade aquí otros si quieres: 'package-lock.json', 'yarn.lock', …
$CONFIG_LIST_ONLY_FILES = ['composer.lock'];

// Extensiones SIEMPRE tratadas como binarias (nunca incluyen contenido)
$CONFIG_ALWAYS_BINARY = [
    'jpg','jpeg','png','gif','bmp','webp','ico','tif','tiff',
    'avif','heic','heif','raw','psd','ai','eps',
    'zip','rar','7z','tar','gz','tgz','bz2','xz','lz','lzma',
    'exe','dll','so','dylib','bin','msi','app','deb','rpm',
    'apk','jar','war','class','pyc','o','obj',
    'pdf','doc','docx','xls','xlsx','ppt','pptx',
    'odt','ods','odp','rtf',
    'mp3','wav','ogg','oga','flac','aac','m4a','wma','opus',
    'mp4','avi','mkv','mov','wmv','flv','webm','m4v','mpg','mpeg',
    'ttf','otf','woff','woff2','eot',
    'sqlite','sqlite3','db','mdb','accdb','iso','img','dmg','swf',
];

// Mostrar árbol de directorios en el .txt
$CONFIG_SHOW_TREE = true;

// ============================================================
// PREPARACIÓN
// ============================================================
$baseDir    = __DIR__;
$outputFile = $baseDir . '/proyecto.txt';
$selfFile   = basename(__FILE__);

$ignoredPaths = [
    'proyecto.txt',
    $selfFile,
    '.git', '.svn', '.hg', '.idea', '.vscode',
    'node_modules', 'bower_components',
    'cache', 'tmp', 'temp', 'logs',
    // OJO: 'vendor' YA NO se ignora aquí: pasó a $CONFIG_LIST_ONLY_DIRS
    // para que sus archivos se listen (sin contenido) en el documento.
];

// Argumento CLI opcional: --ext=php,js,css
if (PHP_SAPI === 'cli' && !empty($argv)) {
    foreach ($argv as $arg) {
        if (strpos($arg, '--ext=') === 0) {
            $list = array_filter(array_map('trim', explode(',', substr($arg, 6))));
            $CONFIG_INCLUDE_CONTENT = array_values($list);
        }
    }
}

// ============================================================
// FUNCIONES AUXILIARES
// ============================================================

function isIgnored(string $filePath, string $baseDir, array $ignoredPaths): bool
{
    $relative = ltrim(str_replace($baseDir, '', $filePath), '/\\');
    $parts    = preg_split('/[\/\\\\]+/', $relative);
    foreach ($ignoredPaths as $ignored) {
        if (in_array($ignored, $parts, true) || $relative === $ignored) {
            return true;
        }
    }
    return false;
}

function formatBytes(int $bytes): string
{
    if ($bytes < 1024)       return $bytes . ' B';
    if ($bytes < 1048576)    return round($bytes / 1024, 2) . ' KB';
    if ($bytes < 1073741824) return round($bytes / 1048576, 2) . ' MB';
    return round($bytes / 1073741824, 2) . ' GB';
}

/**
 * Extensión "lógica" del archivo, reconociendo los archivos de proyecto:
 *   LICENSE / LICENCE / COPYING → 'license'
 *   README.md / CONTRIBUTING.md → 'md'
 *   .gitignore / .gitkeep / .htaccess / .editorconfig → su nombre sin punto
 *   Makefile / Dockerfile       → 'makefile' / 'dockerfile'
 *   resto                       → extensión real en minúsculas ('' si no tiene)
 */
function detectExt(string $basename): string
{
    $lower = strtolower($basename);

    // Archivos conocidos SIN extensión real
    $specials = [
        'license'    => 'license',
        'licence'    => 'license',
        'copying'    => 'license',
        'authors'    => 'authors',
        'notice'     => 'notice',
        'makefile'   => 'makefile',
        'dockerfile' => 'dockerfile',
    ];
    if (isset($specials[$lower])) return $specials[$lower];

    // Dotfiles de una sola parte: .gitignore, .htaccess, .gitkeep…
    if ($lower[0] === '.' && substr_count($lower, '.') === 1) {
        return substr($lower, 1);
    }

    return strtolower(pathinfo($basename, PATHINFO_EXTENSION));
}

function isTextFile(string $filePath): bool
{
    $handle = @fopen($filePath, 'rb');
    if (!$handle) return false;
    $chunk = fread($handle, 8192);
    fclose($handle);
    if ($chunk === false || $chunk === '') return true;
    if (strpos($chunk, "\0") !== false) return false;
    $len = strlen($chunk);
    $printable = 0;
    for ($i = 0; $i < $len; $i++) {
        $c = ord($chunk[$i]);
        if ($c >= 32 || $c === 9 || $c === 10 || $c === 13) $printable++;
    }
    return ($printable / $len) > 0.9;
}

/**
 * Escanea el proyecto. Devuelve [files, extensions].
 * Cada archivo lleva:
 *   list_only_dir  → nombre del dir de solo-listado que lo contiene (o null)
 *   list_only_file → true si es un archivo de solo-listado (composer.lock…)
 * Las extensiones de archivos de solo-listado NO se ofrecen en el selector
 * (así el formulario no se llena con los miles de .php de vendor/).
 */
function scanProject(
    string $baseDir,
    array $ignoredPaths,
    array $binaryExtensions,
    array $listOnlyDirs,
    array $listOnlyFiles
): array {
    $files      = [];
    $extensions = [];

    $iterator = new RecursiveIteratorIterator(
        new RecursiveDirectoryIterator($baseDir, RecursiveDirectoryIterator::SKIP_DOTS),
        RecursiveIteratorIterator::SELF_FIRST
    );

    foreach ($iterator as $file) {
        if (!$file->isFile()) continue;
        $filePath = $file->getPathname();
        if (isIgnored($filePath, $baseDir, $ignoredPaths)) continue;

        $rel   = '/' . ltrim(str_replace($baseDir, '', $filePath), '/\\');
        $rel   = str_replace('\\', '/', $rel);
        $parts = explode('/', ltrim($rel, '/'));
        $base  = strtolower(basename($filePath));
        $ext   = detectExt(basename($filePath));
        $size  = (int)$file->getSize();

        // ¿Está dentro de un directorio de solo-listado (vendor/, composer/)?
        $listOnlyDir = null;
        foreach ($listOnlyDirs as $d) {
            if (in_array($d, $parts, true)) { $listOnlyDir = $d; break; }
        }
        $listOnlyFile = in_array($base, $listOnlyFiles, true);
        $listOnly     = ($listOnlyDir !== null) || $listOnlyFile;

        $files[] = [
            'path'           => $filePath,
            'relative'       => $rel,
            'ext'            => $ext,
            'size'           => $size,
            'list_only_dir'  => $listOnlyDir,
            'list_only_file' => $listOnlyFile,
        ];

        // Solo los archivos "normales" de texto alimentan el selector
        if (!$listOnly && ($ext === '' || !in_array($ext, $binaryExtensions, true))) {
            $extensions[$ext] = ($extensions[$ext] ?? 0) + 1;
        }
    }

    ksort($extensions);
    usort($files, fn($a, $b) => strcmp($a['relative'], $b['relative']));
    return [$files, $extensions];
}

/**
 * Árbol de directorios. Los dirs de solo-listado se colapsan en UNA línea
 * con su nº de archivos y tamaño (vendor/ puede tener miles de archivos).
 */
function buildTree(array $files, array $listOnlyDirs): array
{
    $tree      = [];
    $collapsed = []; // path => ['count'=>n, 'bytes'=>b, 'parts'=>[…]]

    foreach ($files as $file) {
        $parts = explode('/', ltrim($file['relative'], '/'));

        // --- archivos de vendor/: acumular en el nodo colapsado ---
        if ($file['list_only_dir'] !== null) {
            $pos      = array_search($file['list_only_dir'], $parts, true);
            $dirParts = array_slice($parts, 0, $pos + 1);
            $key      = implode('/', $dirParts);
            if (!isset($collapsed[$key])) {
                $collapsed[$key] = ['count' => 0, 'bytes' => 0, 'parts' => $dirParts];
            }
            $collapsed[$key]['count']++;
            $collapsed[$key]['bytes'] += $file['size'];
            continue;
        }

        // --- archivo normal: insertar en el árbol ---
        $cur = &$tree;
        $n   = count($parts);
        foreach ($parts as $i => $part) {
            if ($i === $n - 1) {
                $cur[$part] = ['__file__' => true];
            } else {
                if (!isset($cur[$part])) $cur[$part] = [];
                $cur = &$cur[$part];
            }
        }
        unset($cur);
    }

    // --- inyectar los nodos colapsados (vendor/, composer/…) ---
    foreach ($collapsed as $info) {
        $cur = &$tree;
        $n   = count($info['parts']);
        foreach ($info['parts'] as $i => $part) {
            if ($i === $n - 1) {
                $cur[$part] = ['__collapsed__' => $info];
            } else {
                if (!isset($cur[$part])) $cur[$part] = [];
                $cur = &$cur[$part];
            }
        }
        unset($cur);
    }

    return $tree;
}

function renderTree(array $tree, string $prefix = ''): array
{
    $lines = [];
    $dirs = $files = [];
    foreach (array_keys($tree) as $k) {
        if (isset($tree[$k]['__file__'])) $files[] = $k;
        else $dirs[] = $k;
    }
    $entries = array_merge($dirs, $files);
    $last = count($entries) - 1;

    foreach ($entries as $i => $name) {
        $isLast     = ($i === $last);
        $connector  = $isLast ? '└── ' : '├── ';
        $nextPrefix = $prefix . ($isLast ? '    ' : '│   ');

        if (isset($tree[$name]['__file__'])) {
            $lines[] = $prefix . $connector . $name;
        } elseif (isset($tree[$name]['__collapsed__'])) {
            // Directorio de solo-listado: una línea con el resumen
            $info    = $tree[$name]['__collapsed__'];
            $lines[] = $prefix . $connector . $name . '/  [Composer: '
                . $info['count'] . ' archivos · ' . formatBytes($info['bytes'])
                . ' — solo listado, sin contenido]';
        } else {
            $lines[] = $prefix . $connector . $name . '/';
            $lines = array_merge($lines, renderTree($tree[$name], $nextPrefix));
        }
    }
    return $lines;
}

// ============================================================
// SELECCIÓN DE EXTENSIONES (CLI / WEB / CONFIG)
// ============================================================

function promptCli(array $extensions): array
{
    echo "\n==================================================\n";
    echo " Extensiones de texto detectadas en el proyecto\n";
    echo " (vendor/ y composer.lock se listan SIN contenido)\n";
    echo "==================================================\n";
    $i = 1; $map = [];
    foreach ($extensions as $ext => $count) {
        $label = $ext === '' ? '(sin ext)' : $ext;
        printf("  [%2d] %-12s %d archivo%s\n",
            $i, $label, $count, $count === 1 ? '' : 's');
        $map[$i] = $ext;
        $i++;
    }
    echo "\n¿Qué extensiones deben INCLUIR SU CONTENIDO?\n";
    echo "  - Lista de números: 1,3,5\n";
    echo "  - 'all'  : todas\n";
    echo "  - 'none' : ninguna (solo se listan rutas)\n";
    echo "  - Enter  : todas por defecto\n";
    echo "Opción: ";
    $input = trim((string) fgets(STDIN));

    if ($input === '' || strtolower($input) === 'all') return array_keys($extensions);
    if (strtolower($input) === 'none') return [];

    $selected = [];
    foreach (explode(',', $input) as $num) {
        $num = (int) trim($num);
        if (isset($map[$num]) && !in_array($map[$num], $selected, true)) {
            $selected[] = $map[$num];
        }
    }
    return $selected;
}

function showWebForm(array $extensions, bool $composerDetected): void
{
    header('Content-Type: text/html; charset=utf-8');
    ?>
<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8">
<title>Generador de proyecto.txt</title>
<style>
body { font-family: system-ui, sans-serif; max-width: 720px; margin: 2rem auto; padding: 0 1rem; }
h1 { color: #333; }
.ext-list { display: grid; grid-template-columns: repeat(auto-fill, minmax(180px, 1fr)); gap: .4rem; margin: 1rem 0; }
label { padding: .5rem; border: 1px solid #ddd; border-radius: 6px; cursor: pointer; display: flex; align-items: center; gap: .5rem; }
label:hover { background: #f5f5f5; }
.count { color: #888; font-size: .85em; margin-left: auto; }
.actions { margin-top: 1.5rem; display: flex; gap: 1rem; }
button { padding: .7rem 1.4rem; font-size: 1rem; border: none; border-radius: 6px; cursor: pointer; }
.primary { background: #2563eb; color: white; }
.secondary { background: #eee; }
.note { background: #f0f6ff; border: 1px solid #bcd4f5; border-radius: 6px; padding: .6rem .9rem; font-size: .9em; color: #33507a; }
</style>
</head>
<body>
<h1>Generar documentación del proyecto</h1>
<p>Se listarán <strong>todos</strong> los archivos. Solo los que tengan las extensiones marcadas incluirán su contenido.</p>
<p class="note">
    📦 Composer <?= $composerDetected ? 'detectado' : 'no detectado (configuración lista para el futuro)' ?>:
    las carpetas <code>vendor/</code> / <code>composer/</code> y el archivo
    <code>composer.lock</code> se <strong>listan siempre</strong> (rutas y tamaños),
    pero <strong>nunca incluyen su contenido</strong>, aunque marques su extensión.
</p>
<form method="post">
<div class="ext-list">
<?php foreach ($extensions as $ext => $count): ?>
<label>
<input type="checkbox" name="extensions[]"
value="<?= htmlspecialchars($ext) ?>" checked>
<span><?= $ext === '' ? '(sin extensión)' : htmlspecialchars($ext) ?></span>
<span class="count"><?= $count ?></span>
</label>
<?php endforeach; ?>
</div>
<div class="actions">
<button type="submit" class="primary">Generar proyecto.txt</button>
<button type="button" class="secondary" onclick="document.querySelectorAll('input[type=checkbox]').forEach(c=>c.checked=false)">Desmarcar todo</button>
<button type="button" class="secondary" onclick="document.querySelectorAll('input[type=checkbox]').forEach(c=>c.checked=true)">Marcar todo</button>
</div>
</form>
</body>
</html>
    <?php
}

// ============================================================
// FLUJO PRINCIPAL
// ============================================================

[$files, $foundExtensions] = scanProject(
    $baseDir, $ignoredPaths, $CONFIG_ALWAYS_BINARY,
    $CONFIG_LIST_ONLY_DIRS, $CONFIG_LIST_ONLY_FILES
);

if (empty($files)) {
    die("No se encontraron archivos para procesar.\n");
}

// ¿Hay Composer en el proyecto? (vendor/ o composer.json en la raíz)
$composerDetected = is_dir($baseDir . '/vendor')
    || is_dir($baseDir . '/composer')
    || file_exists($baseDir . '/composer.json');

// Determinar qué extensiones incluirán contenido
if (is_array($CONFIG_INCLUDE_CONTENT)) {
    $includeExtensions = $CONFIG_INCLUDE_CONTENT;
} elseif (PHP_SAPI === 'cli') {
    $includeExtensions = promptCli($foundExtensions);
} else {
    if ($_SERVER['REQUEST_METHOD'] === 'POST' && isset($_POST['extensions'])) {
        $includeExtensions = array_values((array) $_POST['extensions']);
    } else {
        showWebForm($foundExtensions, $composerDetected);
        exit;
    }
}

// ============================================================
// GENERACIÓN DEL ARCHIVO
// ============================================================
$handle = fopen($outputFile, 'w');
if (!$handle) {
    die("Error: no se pudo crear {$outputFile}\n");
}

fwrite($handle, "DOCUMENTACIÓN DEL PROYECTO\n");
fwrite($handle, "Generado: " . date('Y-m-d H:i:s') . "\n");
fwrite($handle, "Directorio raíz: {$baseDir}\n");
fwrite($handle, "Composer detectado: " . ($composerDetected ? 'sí' : 'no') . "\n");
fwrite($handle, "Directorios de solo listado (sin contenido): " . implode(', ', $CONFIG_LIST_ONLY_DIRS) . "\n");
fwrite($handle, "Archivos de solo listado (sin contenido): " . implode(', ', $CONFIG_LIST_ONLY_FILES) . "\n");
fwrite($handle, "Extensiones con contenido incluido: " .
    (empty($includeExtensions)
        ? '(ninguna)'
        : implode(', ', array_map(fn($e) => $e === '' ? '(sin ext)' : $e, $includeExtensions))) . "\n");
fwrite($handle, str_repeat('=', 80) . "\n");

// --- Árbol de directorios (vendor/ colapsado en una línea) ---
if ($CONFIG_SHOW_TREE) {
    fwrite($handle, "ESTRUCTURA DEL PROYECTO\n");
    fwrite($handle, str_repeat('-', 80) . "\n");
    fwrite($handle, "/\n");
    $tree = buildTree($files, $CONFIG_LIST_ONLY_DIRS);
    foreach (renderTree($tree) as $line) {
        fwrite($handle, $line . "\n");
    }
    fwrite($handle, "\n" . str_repeat('=', 80) . "\n");
}

// --- Detalle por archivo ---
$textCount     = 0;
$binaryCount   = 0;
$omittedCount  = 0;
$composerCount = 0;
$lockCount     = 0;

foreach ($files as $file) {
    $ext            = $file['ext'];
    $isBinary       = in_array($ext, $CONFIG_ALWAYS_BINARY, true);
    $includeContent = in_array($ext, $includeExtensions, true);

    fwrite($handle, "ruta: {$file['relative']}\n");

    if ($file['list_only_dir'] !== null) {
        // Archivo dentro de vendor/ (o composer/): solo ruta y tamaño
        fwrite($handle, "[COMPOSER («{$file['list_only_dir']}») - solo listado - "
            . formatBytes($file['size']) . " - contenido omitido]\n");
        $composerCount++;
    } elseif ($file['list_only_file']) {
        // composer.lock y similares: solo ruta y tamaño
        fwrite($handle, "[ARCHIVO DE BLOQUEO - solo listado - "
            . formatBytes($file['size']) . " - contenido omitido]\n");
        $lockCount++;
    } elseif ($isBinary) {
        fwrite($handle, "[ARCHIVO BINARIO - " . formatBytes($file['size']) . " - contenido omitido]\n");
        $binaryCount++;
    } elseif ($includeContent) {
        if ($file['size'] === 0) {
            // .gitkeep y otros archivos vacíos
            fwrite($handle, "[ARCHIVO VACÍO - 0 B]\n");
        } else {
            $content = @file_get_contents($file['path']);
            if ($content === false) $content = '[No se pudo leer el archivo]';
            fwrite($handle, "contenido:\n{$content}\n");
        }
        $textCount++;
    } else {
        fwrite($handle, "[CONTENIDO OMITIDO - ext: " . ($ext ?: 'sin ext') .
            " - " . formatBytes($file['size']) . " - no seleccionada]\n");
        $omittedCount++;
    }
    fwrite($handle, str_repeat('-', 80) . "\n");
}

// --- Resumen ---
fwrite($handle, "RESUMEN\n");
fwrite($handle, "Archivos con contenido incluido: {$textCount}\n");
fwrite($handle, "Archivos binarios (solo listados): {$binaryCount}\n");
fwrite($handle, "Archivos de composer/vendor (solo listados): {$composerCount}\n");
fwrite($handle, "Archivos de bloqueo (solo listados): {$lockCount}\n");
fwrite($handle, "Archivos omitidos por configuración: {$omittedCount}\n");
fwrite($handle, "Total de archivos procesados: " . count($files) . "\n");
fclose($handle);

// --- Salida ---
$summary = "Proceso finalizado.\n"
    . "  - Con contenido: {$textCount}\n"
    . "  - Binarios (solo listados): {$binaryCount}\n"
    . "  - Composer/vendor (solo listados): {$composerCount}\n"
    . "  - Bloqueo (solo listados): {$lockCount}\n"
    . "  - Omitidos por configuración: {$omittedCount}\n"
    . "  - Guardado en: proyecto.txt\n";

if (PHP_SAPI === 'cli') {
    echo $summary;
} else {
    header('Content-Type: text/plain; charset=utf-8');
    echo $summary;
}