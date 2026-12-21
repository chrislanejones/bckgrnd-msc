<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Support\Project\ProjectFiles;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The phone's project store: the same files, the same compare-and-swap and the same
 * snapshot validation as the desktop app's store (App\Support\Project\ProjectFiles,
 * synced from the root), in the app's own storage. NativePHP keeps storage/ in a
 * persisted_data directory that survives app updates and, unlike the WebView's
 * IndexedDB, is never evicted for space.
 *
 * Only the four store actions are here. Opening and saving files outside the app
 * goes through MobileFileController and the system pickers.
 */
final class MobileProjectController
{
    public function handle(Request $request, string $action): JsonResponse
    {
        // The WebView's own page only. Same rule as the desktop bridge.
        if ($request->header('Origin')) {
            abort_unless($request->header('Origin') === $request->getSchemeAndHttpHost(), 403);
        }
        abort_if(strlen($request->getContent()) > 16 * 1024 * 1024, 413);
        $files = new ProjectFiles(storage_path('app/projects'));
        try {
            switch ($action) {
                case 'list':
                    return response()->json($files->records());
                case 'write':
                    $data = $request->validate(['snapshot' => 'required|array', 'expectedRevision' => 'required|integer|min:0']);
                    $files->write($data['snapshot'], $data['expectedRevision']);

                    return response()->json(['ok' => true]);
                case 'recover':
                    $data = $request->validate(['snapshot' => 'required|array']);
                    $kept = $files->write($data['snapshot'], null);

                    return response()->json(['ok' => true, 'kept' => $kept]);
                case 'remove':
                    $files->remove((string) $request->input('id'));

                    return response()->json(['ok' => true]);
                default:
                    abort(404);
            }
        } catch (\Illuminate\Validation\ValidationException|\Symfony\Component\HttpKernel\Exception\HttpExceptionInterface $e) {
            throw $e;
        } catch (\Throwable $e) {
            return response()->json(['message' => $e->getMessage()], 422);
        }
    }
}
