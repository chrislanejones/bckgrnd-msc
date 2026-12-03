<?php

declare(strict_types=1);

/**
 * Router for `php -S`, used by tools/verify-webview.mjs: answers requests the way
 * NativePHP Mobile 4.9's Android WebView does.
 *
 * A URL with an extension on WebViewManager.isStaticAssetExtension (or one of its
 * path hints) is served straight from public/ by PHPWebViewClient.handleAssetRequest,
 * with that class's MIME table, if the file exists. Everything else, .wasm included,
 * goes to Laravel. Each response says which path served it (X-WebView-Route).
 *
 * Done server-side, not with Playwright request interception, because Playwright
 * does not intercept an AudioWorklet's module request.
 */
$url = $_SERVER['REQUEST_URI'];
$path = rawurldecode((string) parse_url($url, PHP_URL_PATH));
$public = realpath(__DIR__.'/../public');

$extensions = ['.js', '.css', '.png', '.jpg', '.jpeg', '.gif', '.svg', '.woff', '.woff2', '.ttf', '.eot', '.ico', '.json', '.map'];
$hints = ['_assets', '/js/', '/css/', '/fonts/', '/images/'];
$static = false;
foreach ($extensions as $ext) {
    $static = $static || str_ends_with($url, $ext) || str_contains($url, $ext.'?');
}
foreach ($hints as $hint) {
    $static = $static || str_contains($url, $hint);
}

if ($static) {
    $clean = ltrim($path, '/');
    foreach ([$clean, 'vendor/'.$clean, 'build/'.$clean] as $candidate) {
        $file = realpath($public.'/'.$candidate);
        if ($file !== false && str_starts_with($file, $public.'/') && is_file($file)) {
            $mime = [
                'html' => 'text/html', 'css' => 'text/css', 'js' => 'application/javascript',
                'png' => 'image/png', 'svg' => 'image/svg+xml', 'json' => 'application/json',
                'woff' => 'font/woff', 'woff2' => 'font/woff2', 'ttf' => 'font/ttf', 'ico' => 'image/x-icon',
            ][strtolower(pathinfo($file, PATHINFO_EXTENSION))] ?? 'application/octet-stream';
            header('Content-Type: '.$mime);
            header('Content-Length: '.filesize($file));
            header('Cache-Control: max-age=86400, public');
            header('X-WebView-Route: asset');
            readfile($file);

            return true;
        }
    }
}

// The PHP handler. Present the request as the front controller's, as the device's
// bridge does; `php -S` would otherwise name the matching public file as the
// script and Laravel would route every existing asset to "/".
header('X-WebView-Route: php');
$_SERVER['SCRIPT_FILENAME'] = $public.'/index.php';
$_SERVER['SCRIPT_NAME'] = '/index.php';
$_SERVER['PHP_SELF'] = '/index.php';
chdir($public);
require $public.'/index.php';
