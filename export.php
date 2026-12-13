<?php
declare(strict_types=1);
// -----------------------------------------------------------------
// Editor de Video · Copyright (C) 2026 Samuel A. Cegovia C.
// SPDX-License-Identifier: GPL-3.0-only
// Licencia: GNU GPLv3 + término adicional de atribución §7(b) → ver LICENSE
// Backend del editor: subida (vídeo + imagen), exportación nativa
// con FFmpeg y limpieza de archivos del servidor.
// -----------------------------------------------------------------
$BASE    = __DIR__;
$UPLOADS = $BASE . '/uploads';
$OUTPUTS = $BASE . '/outputs';
$JOBS    = $BASE . '/jobs';
@mkdir($UPLOADS, 0775, true);
@mkdir($OUTPUTS, 0775, true);
@mkdir($JOBS, 0775, true);

header('Content-Type: application/json; charset=utf-8');
$action = $_GET['action'] ?? '';

try {
    switch ($action) {
        case 'upload':   handleUpload();   break;
        case 'export':   handleExport();   break;
        case 'progress': handleProgress(); break;
        case 'cleanup':  handleCleanup();  break;
        default:         throw new Exception('Acción desconocida');
    }
} catch (Throwable $e) {
    // Log persistente de errores para depuración (error.txt en la raíz)
    @file_put_contents(
        $BASE . '/error.txt',
        '[' . date('Y-m-d H:i:s') . '] ' . $action . ' → ' . $e->getMessage() . PHP_EOL,
        FILE_APPEND
    );
    http_response_code(400);
    echo json_encode(['ok' => false, 'error' => $e->getMessage()]);
    exit;
}

// -----------------------------------------------------------------
// SUBIDA (vídeo o imagen)
// -----------------------------------------------------------------
function handleUpload(): void {
    global $UPLOADS;
    if (empty($_FILES['video'])) throw new Exception('No se recibió archivo');
    $f = $_FILES['video'];
    if ($f['error'] !== UPLOAD_ERR_OK) throw new Exception('Error de subida: ' . $f['error']);

    $ext = strtolower(pathinfo($f['name'], PATHINFO_EXTENSION));
    $videoExts = ['mp4', 'mov', 'mkv', 'webm', 'avi', 'm4v', 'ogv', 'ts', 'mts'];
    $imageExts = ['jpg', 'jpeg', 'png', 'webp', 'gif', 'bmp', 'avif'];

    if (!in_array($ext, $videoExts, true) && !in_array($ext, $imageExts, true)) {
        throw new Exception('Formato no soportado: ' . $ext);
    }

    $id   = bin2hex(random_bytes(8));
    $name = $id . '.' . $ext;
    $dest = $UPLOADS . '/' . $name;
    if (!move_uploaded_file($f['tmp_name'], $dest)) {
        throw new Exception('No se pudo guardar el archivo');
    }

    // --- Rama IMAGEN ---
    if (in_array($ext, $imageExts, true)) {
        uploadImage($id, $dest);
        return;
    }

    // --- Rama VÍDEO (comportamiento original) ---
    // 1. Duración exacta con ffprobe
    $duration = 10.0;
    $cmdProbe = 'ffprobe -v error -select_streams v:0 -show_entries stream=width,height,duration -show_entries format=duration -of json ' . escapeshellarg($dest);
    $probeJson = shell_exec($cmdProbe);
    if ($probeJson) {
        $probeData = json_decode($probeJson, true);
        $d = $probeData['format']['duration'] ?? $probeData['streams'][0]['duration'] ?? 0;
        if ($d > 0) $duration = (float)$d;
    }

    // 2. Miniatura
    $thumbName = $id . '.jpg';
    $thumbPath = $UPLOADS . '/' . $thumbName;
    $thumbUrl  = '';
    $seek = min(1.0, $duration / 2);
    $cmdThumb = 'ffmpeg -y -ss ' . number_format($seek, 2, '.', '') . ' -i ' . escapeshellarg($dest) . ' -vframes 1 -vf "scale=160:-1" ' . escapeshellarg($thumbPath) . ' 2>&1';
    exec($cmdThumb);
    if (file_exists($thumbPath) && filesize($thumbPath) > 0) {
        $thumbUrl = 'uploads/' . $thumbName;
    }

    // 3. Proxy ligero H.264 para reproducción fluida
    $proxyName = $id . '_proxy.mp4';
    $proxyPath = $UPLOADS . '/' . $proxyName;
    $proxyUrl  = '';
    $cmdProxy = 'ffmpeg -y -i ' . escapeshellarg($dest) . ' -vf "scale=854:-2" -c:v libx264 -preset ultrafast -crf 26 -c:a aac -b:a 128k ' . escapeshellarg($proxyPath) . ' 2>&1';
    exec($cmdProxy);
    if (file_exists($proxyPath) && filesize($proxyPath) > 0) {
        $proxyUrl = 'uploads/' . $proxyName;
    }

    echo json_encode([
        'ok'       => true,
        'type'     => 'video',
        'url'      => 'uploads/' . $name,
        'proxyUrl' => $proxyUrl,
        'path'     => 'uploads/' . $name,
        'duration' => $duration,
        'thumb'    => $thumbUrl,
    ]);
}

// -----------------------------------------------------------------
// SUBIDA DE IMAGEN
// -----------------------------------------------------------------
// Normalizamos CUALQUIER imagen a un PNG estático con FFmpeg:
//   · gif/avif → primer fotograma (contenido estático en la timeline).
//   · El export usa ese PNG con -loop 1 (demuxer image2, 100% fiable).
//   · El original se conserva en uploads/ (auditoría / posible reuso).
// Duración por defecto en la timeline: 5 segundos (luego se trima).
// -----------------------------------------------------------------
function uploadImage(string $id, string $dest): void {
    global $UPLOADS, $BASE;
    $IMAGE_SECONDS = 5.0;

    $stillName = $id . '_still.png';
    $stillPath = $UPLOADS . '/' . $stillName;

    $cmdStill = 'ffmpeg -y -i ' . escapeshellarg($dest) . ' -frames:v 1 ' . escapeshellarg($stillPath) . ' 2>&1';
    exec($cmdStill, $out, $rc);
    if ($rc !== 0 || !file_exists($stillPath) || filesize($stillPath) === 0) {
        @file_put_contents($BASE . '/error.txt',
            '[' . date('Y-m-d H:i:s') . "] upload(imagen) ffmpeg:\n" . implode("\n", $out) . PHP_EOL,
            FILE_APPEND);
        throw new Exception('FFmpeg no pudo leer la imagen (¿formato no soportado?). Detalle en error.txt');
    }

    // Miniatura para la biblioteca (si falla, usamos el propio PNG)
    $thumbName = $id . '.jpg';
    $thumbPath = $UPLOADS . '/' . $thumbName;
    $cmdThumb = 'ffmpeg -y -i ' . escapeshellarg($stillPath) . ' -vf "scale=160:-2" ' . escapeshellarg($thumbPath) . ' 2>&1';
    exec($cmdThumb);
    $thumbUrl = (file_exists($thumbPath) && filesize($thumbPath) > 0)
        ? 'uploads/' . $thumbName
        : 'uploads/' . $stillName;

    echo json_encode([
        'ok'       => true,
        'type'     => 'image',
        'url'      => 'uploads/' . basename($dest), // original conservado
        'proxyUrl' => 'uploads/' . $stillName,      // preview universal (PNG)
        'path'     => 'uploads/' . $stillName,      // lo que exporta FFmpeg
        'duration' => $IMAGE_SECONDS,
        'thumb'    => $thumbUrl,
    ]);
}

// -----------------------------------------------------------------
// EXPORTACIÓN (FFmpeg nativo en segundo plano)
// -----------------------------------------------------------------
function handleExport(): void {
    global $UPLOADS, $OUTPUTS, $JOBS, $BASE;
    if (!trim((string)shell_exec('which ffmpeg 2>/dev/null'))) {
        throw new Exception('ffmpeg no está instalado o no está en PATH');
    }
    $raw  = file_get_contents('php://input');
    $data = json_decode($raw, true);
    if (!is_array($data)) throw new Exception('JSON inválido');

    $clips    = $data['clips']    ?? [];
    $settings = $data['settings'] ?? [];
    if (empty($clips)) throw new Exception('Sin clips para exportar');

    $res = $settings['resolution'] ?? '1280x720';
    if (!preg_match('/^\d+x\d+$/', $res)) throw new Exception('Resolución inválida');
    [$W, $H] = array_map('intval', explode('x', $res));
    $crf = max(0, min(51, (int)($settings['crf'] ?? 23)));
    $fps = max(1, min(120, (int)($settings['fps'] ?? 30)));
    $abr = $settings['audioBitrate'] ?? '192k';
    if (!preg_match('/^\d+k$/', $abr)) $abr = '192k';

    usort($clips, fn($a, $b) => ($a['timelineStart'] ?? 0) <=> ($b['timelineStart'] ?? 0));

    $uploadsReal = realpath($UPLOADS);
    $inputs      = [];
    $filter      = [];
    $concatIn    = [];
    $inputIdx    = 0;
    $idx         = 0;
    $currentTime = 0.0;

    foreach ($clips as $clip) {
        $rel  = (string)($clip['file'] ?? '');
        $full = realpath($BASE . '/' . $rel);
        if (!$full || !$uploadsReal || strpos($full, $uploadsReal) !== 0) {
            throw new Exception('Archivo inválido: ' . $rel);
        }
        $in  = (float)($clip['inPoint']       ?? 0);
        $out = (float)($clip['outPoint']      ?? 0);
        $ts  = (float)($clip['timelineStart'] ?? 0);
        $dur = $out - $in;
        if ($dur <= 0.01) continue;

        // hueco (negro) antes del clip
        $gap = $ts - $currentTime;
        if ($gap > 0.05) {
            $g = number_format($gap, 3, '.', '');
            $filter[] = "color=c=black:s={$W}x{$H}:r={$fps}:d={$g},format=yuv420p[v_g{$idx}]";
            $filter[] = "anullsrc=channel_layout=stereo:sample_rate=48000,atrim=duration={$g}[a_g{$idx}]";
            $concatIn[] = "[v_g{$idx}][a_g{$idx}]";
        }

        $tt = number_format($dur, 3, '.', '');

        // ¿Es una imagen? Por el flag del frontend o por la extensión.
        $isImage = (($clip['type'] ?? '') === 'image')
            || preg_match('/\.(png|jpe?g|webp|gif|bmp|avif)$/i', $rel);

        if ($isImage) {
            // IMAGEN: -loop 1 genera vídeo estático durante $dur.
            // Audio: silencio puro (anullsrc recortado a la duración).
            $inputs[] = "-loop 1 -framerate {$fps} -t {$tt} -i " . escapeshellarg($full);
            $filter[] =
                "[{$inputIdx}:v]" .
                "scale={$W}:{$H}:force_original_aspect_ratio=decrease," .
                "pad={$W}:{$H}:(ow-iw)/2:(oh-ih)/2,setsar=1," .
                "fps={$fps},format=yuv420p,setpts=PTS-STARTPTS[v{$idx}]";
            $filter[] =
                "anullsrc=channel_layout=stereo:sample_rate=48000," .
                "atrim=duration={$tt},asetpts=PTS-STARTPTS[a{$idx}]";
        } else {
            // VÍDEO (comportamiento original)
            $ss = number_format($in, 3, '.', '');
            $inputs[] = "-ss {$ss} -t {$tt} -i " . escapeshellarg($full);
            $filter[] =
                "[{$inputIdx}:v]" .
                "scale={$W}:{$H}:force_original_aspect_ratio=decrease," .
                "pad={$W}:{$H}:(ow-iw)/2:(oh-ih)/2,setsar=1," .
                "fps={$fps},format=yuv420p,setpts=PTS-STARTPTS[v{$idx}]";
            $filter[] =
                "[{$inputIdx}:a]" .
                "aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo," .
                "asetpts=PTS-STARTPTS[a{$idx}]";
        }

        $concatIn[] = "[v{$idx}][a{$idx}]";
        $inputIdx++;
        $currentTime = $ts + $dur;
        $idx++;
    }

    if (empty($concatIn)) throw new Exception('Sin contenido para exportar');
    $n = count($concatIn);
    $filter[] = implode('', $concatIn) . "concat=n={$n}:v=1:a=1[outv][outa]";
    $totalDur = $currentTime;

    $jobId    = bin2hex(random_bytes(8));
    $outFile  = $OUTPUTS . '/' . $jobId . '.mp4';
    $logFile  = $JOBS . '/' . $jobId . '.log';
    $doneFile = $JOBS . '/' . $jobId . '.done';
    $progFile = $JOBS . '/' . $jobId . '.progress';
    $shFile   = $JOBS . '/' . $jobId . '.sh';
    $jobFile  = $JOBS . '/' . $jobId . '.json';

    $filterStr = implode(';', $filter);
    $ffmpegCmd =
        'ffmpeg -y -hide_banner -loglevel error '
        . implode(' ', $inputs)
        . ' -filter_complex ' . escapeshellarg($filterStr)
        . ' -map "[outv]" -map "[outa]"'
        . ' -c:v libx264 -preset medium -crf ' . $crf
        . ' -pix_fmt yuv420p -r ' . $fps
        . ' -c:a aac -b:a ' . $abr
        . ' -movflags +faststart'
        . ' -progress ' . escapeshellarg($progFile)
        . ' ' . escapeshellarg($outFile);

    $sh = "#!/bin/bash\n"
        . $ffmpegCmd . ' > ' . escapeshellarg($logFile) . " 2>&1\n"
        . 'echo $? > ' . escapeshellarg($doneFile) . "\n";

    file_put_contents($shFile, $sh);
    file_put_contents($jobFile, json_encode([
        'done'     => false,
        'totalDur' => $totalDur,
        'out'      => $outFile,
    ]));

    exec('nohup bash ' . escapeshellarg($shFile) . ' > /dev/null 2>&1 &');
    echo json_encode(['ok' => true, 'job' => $jobId]);
}

// -----------------------------------------------------------------
// PROGRESO
// -----------------------------------------------------------------
function handleProgress(): void {
    global $JOBS;
    $id = $_GET['job'] ?? '';
    if (!preg_match('/^[a-f0-9]{16}$/', $id)) throw new Exception('Job inválido');
    $jobFile = $JOBS . '/' . $id . '.json';
    if (!file_exists($jobFile)) throw new Exception('Job no encontrado');
    $job = json_decode((string)file_get_contents($jobFile), true);

    $progFile = $JOBS . '/' . $id . '.progress';
    $doneFile = $JOBS . '/' . $id . '.done';
    $logFile  = $JOBS . '/' . $id . '.log';

    $prog   = 0.0;
    $status = 'Procesando…';
    if (file_exists($progFile) && $job['totalDur'] > 0) {
        $fh = @fopen($progFile, 'r');
        if ($fh) {
            while (($line = fgets($fh)) !== false) {
                if (strpos($line, 'out_time=') === 0) {
                    $t = trim(substr($line, 9));
                    $p = explode(':', $t);
                    if (count($p) === 3) {
                        $sec = (int)$p[0] * 3600 + (int)$p[1] * 60 + (float)$p[2];
                        $prog = min(0.99, $sec / $job['totalDur']);
                        $status = sprintf('Procesando: %.1f%%', $prog * 100);
                    }
                }
            }
            fclose($fh);
        }
    }

    $done  = file_exists($doneFile);
    $url   = null;
    $error = null;
    if ($done) {
        $code = (int)trim((string)@file_get_contents($doneFile));
        if ($code === 0 && file_exists($job['out']) && filesize($job['out']) > 0) {
            $prog   = 1.0;
            $status = 'Completado';
            $url    = 'outputs/' . basename($job['out']);
        } else {
            $prog   = 1.0;
            $status = 'Error';
            $tail   = @file_get_contents($logFile);
            $error  = 'FFmpeg falló (código ' . $code . ')'
                . ($tail ? ': ' . substr($tail, -400) : '');
        }
    }

    echo json_encode([
        'progress' => $prog,
        'status'   => $status,
        'done'     => $done,
        'url'      => $url,
        'error'    => $error,
    ]);
}

// -----------------------------------------------------------------
// LIMPIEZA DEL SERVIDOR (vaciado total de uploads/, outputs/, jobs/)
// -----------------------------------------------------------------
// Seguridad: se rechaza si hay una exportación viva (un .sh o .progress
// reciente sin su .done). Las carpetas raíz se conservan; solo se
// borra su contenido (archivos y subcarpetas).
// -----------------------------------------------------------------
function handleCleanup(): void {
    global $UPLOADS, $OUTPUTS, $JOBS;

    foreach (glob($JOBS . '/*.progress') ?: [] as $pf) {
        $jid = basename($pf, '.progress');
        if (!file_exists($JOBS . '/' . $jid . '.done') && (time() - filemtime($pf)) < 30) {
            throw new Exception('Hay una exportación en curso. Espera a que termine antes de limpiar.');
        }
    }
    foreach (glob($JOBS . '/*.sh') ?: [] as $sf) {
        $jid = basename($sf, '.sh');
        if (!file_exists($JOBS . '/' . $jid . '.done') && (time() - filemtime($sf)) < 30) {
            throw new Exception('Hay una exportación recién lanzada. Espera a que termine antes de limpiar.');
        }
    }

    $files = 0;
    $bytes = 0;
    foreach ([$UPLOADS, $OUTPUTS, $JOBS] as $dir) {
        emptyDir($dir, $files, $bytes);
    }

    echo json_encode([
        'ok'    => true,
        'files' => $files,
        'bytes' => $bytes,
        'mb'    => round($bytes / 1048576, 2),
    ]);
}

// Borra recursivamente el CONTENIDO de $dir (no la carpeta en sí).
function emptyDir(string $dir, int &$files, int &$bytes): void {
    if (!is_dir($dir)) return;
    foreach (scandir($dir) ?: [] as $f) {
        if ($f === '.' || $f === '..') continue;
        $p = $dir . '/' . $f;
        if (is_dir($p)) {
            emptyDir($p, $files, $bytes);
            @rmdir($p);
        } else {
            $sz = (int)@filesize($p);
            if (@unlink($p)) { $files++; $bytes += $sz; }
        }
    }
}