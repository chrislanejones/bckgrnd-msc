<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * Serves .wasm files from public/ with the WebAssembly MIME type.
 *
 * NativePHP Mobile's Android WebView answers a request for a file in public/
 * directly only when the extension is on its static list (WebViewManager
 * isStaticAssetExtension), and .wasm is not there, so the engine request reaches
 * Laravel. The engine reads the bytes with fetch().arrayBuffer() and checks their
 * hash against the build manifest, so the type is not strictly required today; it
 * is set anyway so WebAssembly.instantiateStreaming works if anything adopts it.
 */
final class WasmAssetController
{
    public function __invoke(string $path): BinaryFileResponse
    {
        // realpath() throws on a NUL byte; a path with one is never a real asset.
        abort_if(str_contains($path, "\0"), 404);

        $public = realpath(public_path());
        $file = $public === false ? false : realpath($public.DIRECTORY_SEPARATOR.$path);

        // realpath resolves `..` and symlinks; the result must still be a .wasm
        // file inside public/, or this would read any file the app can.
        abort_unless(
            $file !== false
                && str_starts_with($file, $public.DIRECTORY_SEPARATOR)
                && str_ends_with($file, '.wasm')
                && is_file($file),
            404,
        );

        return response()->file($file, [
            'Content-Type' => 'application/wasm',
            // Names are fixed and the URL carries ?v=<buildId>; the bundle only
            // changes with an app update, which re-extracts it anyway.
            'Cache-Control' => 'public, max-age=86400',
        ]);
    }
}
