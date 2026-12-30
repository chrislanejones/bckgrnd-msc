<?php

declare(strict_types=1);

use App\Http\Controllers\PresetController;
use App\Http\Controllers\TrackController;
use App\Http\Controllers\VariationController;
use Illuminate\Support\Facades\Route;

/**
 * The shared API, served by the shared controllers (synced from the repository
 * root by scripts/sync-shared.mjs). Same paths as the root app's routes/api.php,
 * so the React app needs no mobile switch. tests/Feature/SharedRoutesTest pins
 * that every root API route is either here or listed as desktop-only.
 *
 * Not here: /api/native/projects/{action}. That is the desktop file bridge
 * (native Open/Save dialogs, Reveal in folder), built on nativephp/desktop.
 */
Route::get('/tracks', [TrackController::class, 'index']);
Route::get('/tracks/{id}', [TrackController::class, 'show']);

Route::post('/variations', [VariationController::class, 'store']);

// Saved mixes: JSON on the phone's own app storage, which NativePHP keeps in a
// persisted_data directory that survives app updates.
Route::get('/presets', [PresetController::class, 'index']);
Route::post('/presets', [PresetController::class, 'store']);
Route::get('/presets/{id}', [PresetController::class, 'show']);
Route::delete('/presets/{id}', [PresetController::class, 'destroy']);

Route::get('/health', function (): \Illuminate\Http\JsonResponse {
    return response()->json([
        'ok' => true,
        'engine' => 'bckgrnd-msc-engine (wasm)',
        'tracks' => count(\App\Support\Music\Library::all()),
        'presetDisk' => config('bckgrnd.preset_disk'),
        'presetsWritable' => (bool) config('bckgrnd.presets_writable'),
        'shell' => 'mobile',
    ]);
});

// Mobile only. The phone's project store and its files in and out; see the two
// controllers. /api/native/projects stays the desktop's.
Route::post('/mobile/projects/{action}', [\App\Http\Controllers\MobileProjectController::class, 'handle'])
    ->where('action', 'list|write|recover|remove');
Route::post('/mobile/files/pick', [\App\Http\Controllers\MobileFileController::class, 'pick']);
Route::get('/mobile/files/picked', [\App\Http\Controllers\MobileFileController::class, 'picked']);
Route::post('/mobile/files/outbox/{id}', [\App\Http\Controllers\MobileFileController::class, 'chunk']);
Route::post('/mobile/files/room', [\App\Http\Controllers\MobileFileController::class, 'room']);
Route::post('/mobile/files/outbox/{id}/finish', [\App\Http\Controllers\MobileFileController::class, 'finish']);
Route::post('/mobile/files/outbox/{id}/discard', [\App\Http\Controllers\MobileFileController::class, 'discard']);
Route::post('/mobile/files/outbox/{id}/share', [\App\Http\Controllers\MobileFileController::class, 'share']);
Route::post('/mobile/files/outbox/{id}/save', [\App\Http\Controllers\MobileFileController::class, 'save']);
