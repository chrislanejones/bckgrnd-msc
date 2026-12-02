<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Support\Music\Library;
use Composer\InstalledVersions;
use Illuminate\Contracts\View\View;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\File;
use Illuminate\Support\Facades\Log;
use Native\Mobile\Facades\System;
use Throwable;

/**
 * The PHP half of the mobile diagnostics screen: what the embedded runtime can
 * report about itself. The page (public/diagnostics.js) adds everything only the
 * WebView knows: secure context, AudioWorklet, the audio context, asset loading
 * and a real playback run through the engine.
 */
final class DiagnosticsController
{
    public function __invoke(): View
    {
        return view('diagnostics', ['facts' => $this->collect()]);
    }

    public function facts(): JsonResponse
    {
        return response()->json($this->collect());
    }

    /**
     * Keep a report in the app's storage, where `php artisan native:tail` (the log
     * line) or `adb shell run-as <app id> cat ...` (the file) can reach it. Echoes
     * the nonce so the page can prove its POST body arrived intact.
     */
    public function store(Request $request): JsonResponse
    {
        $data = $request->validate([
            'nonce' => ['required', 'string', 'regex:/^[0-9a-f]{16}$/'],
            'report' => ['required', 'array'],
        ]);

        $json = json_encode($data['report'], JSON_PRETTY_PRINT | JSON_UNESCAPED_SLASHES | JSON_THROW_ON_ERROR);
        abort_if(strlen($json) > 1_000_000, 413, 'Report too large.');

        $dir = storage_path('app/diagnostics');
        File::ensureDirectoryExists($dir, 0700);
        $name = now()->format('Ymd-His').'-'.$data['nonce'].'.json';
        file_put_contents($dir.'/'.$name, $json);
        file_put_contents($dir.'/latest.json', $json);

        $checks = (array) ($data['report']['checks'] ?? []);
        $failed = array_keys(array_filter($checks, fn ($c) => is_array($c) && empty($c['ok']) && empty($c['warn'])));
        Log::info('bckgrnd mobile diagnostics', [
            'file' => 'storage/app/diagnostics/'.$name,
            'checks' => count($checks),
            'failed' => $failed,
            'audio' => $data['report']['audio'] ?? null,
        ]);

        return response()->json([
            'nonce' => $data['nonce'],
            'path' => 'storage/app/diagnostics/'.$name,
            'bytes' => strlen($json),
        ]);
    }

    /** @return array<string, mixed> */
    private function collect(): array
    {
        $shared = base_path('shared.json');

        return [
            'platform' => $this->attempt(fn () => System::platform()) ?? 'not a device',
            'osVersion' => $this->attempt(fn () => System::osVersion()),
            'nativeRunning' => (bool) config('nativephp-internal.running'),
            'php' => PHP_VERSION,
            'phpSapi' => PHP_SAPI,
            'phpMemoryLimit' => ini_get('memory_limit') ?: null,
            'opcache' => function_exists('opcache_get_status') && (opcache_get_status(false)['opcache_enabled'] ?? false),
            'laravel' => app()->version(),
            'nativephpMobile' => $this->attempt(fn () => InstalledVersions::getPrettyVersion('nativephp/mobile')),
            'appId' => config('nativephp.app_id'),
            'appVersion' => (string) config('nativephp.version'),
            'appVersionCode' => (string) config('nativephp.version_code'),
            'tracks' => $this->attempt(fn () => count(Library::all())),
            'storageWritable' => $this->storageWritable(),
            'shared' => is_file($shared) ? json_decode((string) file_get_contents($shared), true) : null,
        ];
    }

    /** Presets are written under storage/app; prove the app can write there. */
    private function storageWritable(): bool
    {
        $dir = storage_path('app');
        if (! is_dir($dir) && ! @mkdir($dir, 0700, true)) {
            return false;
        }
        $probe = $dir.'/.diagnostics-'.bin2hex(random_bytes(4));
        $ok = @file_put_contents($probe, 'ok') === 2;
        @unlink($probe);

        return $ok;
    }

    private function attempt(callable $read): mixed
    {
        try {
            return $read();
        } catch (Throwable) {
            return null;
        }
    }
}
