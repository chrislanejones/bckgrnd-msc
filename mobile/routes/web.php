<?php

declare(strict_types=1);

use App\Http\Controllers\DiagnosticsController;
use App\Http\Controllers\WasmAssetController;
use Illuminate\Support\Facades\Route;

/**
 * The app shell: the same Blade page and React bundle as desktop and web.
 */
Route::get('/', function (): \Illuminate\Contracts\View\View {
    return view('app');
});

Route::get('/tracks/{id}', function (string $id): \Illuminate\Contracts\View\View {
    return view('app', ['initialTrack' => $id]);
})->where('id', '[a-z0-9_-]+');

/**
 * Mobile diagnostics (temporary, Mobile Night 1). Answers "does the engine run on
 * this phone" with measurements rather than impressions. NATIVEPHP_START_URL can
 * point the app here for a test build.
 */
Route::get('/diagnostics', DiagnosticsController::class);
Route::get('/diagnostics.json', [DiagnosticsController::class, 'facts']);
Route::post('/diagnostics/report', [DiagnosticsController::class, 'store']);

/**
 * The engine binary. NativePHP's Android WebView serves files from public/ itself
 * only for the extensions on its static list, and .wasm is not on it, so a
 * /wasm/... request falls through to PHP. Without this route the engine 404s and
 * the app has a UI but no sound. Registered last; matches only .wasm paths.
 */
Route::get('/{path}', WasmAssetController::class)->where('path', '.+\.wasm');
