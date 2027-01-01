<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Support\Project\ProjectFiles;
use Illuminate\Http\Request;
use Native\Desktop\Dialog;
use Native\Desktop\Facades\Shell;

class NativeProjectController
{
    /** The longest export (30 minutes and its tail, 48 kHz 16-bit stereo) is about 347 MB. */
    public const MAX_BODY = 384 * 1024 * 1024;

    public function handle(Request $request, string $action)
    {
        abort_unless(config('nativephp-internal.running'), 404);
        $secret = (string) config('nativephp-internal.secret');
        abort_unless($secret !== '' && hash_equals(hash_hmac('sha256', 'bckgrnd-projects', $secret), (string) $request->header('X-Bckgrnd-Token')), 403);
        if ($request->header('Origin')) abort_unless($request->header('Origin') === $request->getSchemeAndHttpHost(), 403);
        $size = (int) $request->header('Content-Length');
        abort_if($size > self::MAX_BODY, 413);
        $root = storage_path('app/projects');
        $files = new ProjectFiles($root);
        try {
            switch ($action) {
                case 'list': return response()->json($files->listing());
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
                case 'open':
                    $path = Dialog::new()->asSheet('main')->title('Open Project')->filter('bckgrnd project', ['json'])->open();
                    if (!$path) return response()->json(['cancelled' => true]);
                    abort_unless(is_string($path) && is_file($path) && filesize($path) < 16 * 1024 * 1024, 422);
                    return response()->json(['document' => json_decode(file_get_contents($path), false, flags: JSON_THROW_ON_ERROR)]);
                case 'save-file':
                    $s = $request->input('snapshot'); ProjectFiles::validate($s);
                    $path = Dialog::new()->asSheet('main')->title('Save Project As')->filter('bckgrnd project', ['json'])->save();
                    if (!$path) return response()->json(['cancelled' => true]);
                    ProjectFiles::saveFile($path, $s);
                    $files->linkFile($s['id'], $path);
                    return response()->json(['path' => $path]);
                case 'update-file':
                    $data = $request->validate(['snapshot' => 'required|array']);
                    return response()->json(['path' => $files->updateLinkedFile($data['snapshot'])]);
                case 'export':
                    // Copied from the request to the file: reading a long export whole can run out of memory.
                    $wav = $request->getContent(true);
                    $head = (string) fread($wav, 12);
                    abort_unless(substr($head, 0, 4) === 'RIFF' && substr($head, 8, 4) === 'WAVE', 422);
                    $path = $this->askWhereToExport();
                    if (!$path) return response()->json(['cancelled' => true]);
                    rewind($wav);
                    ProjectFiles::copyToChosenFile($wav, $size, $path);
                    ProjectFiles::atomicWrite(storage_path('app/last-export.json'), json_encode(['path' => $path], JSON_THROW_ON_ERROR));
                    return response()->json(['path' => $path]);
                case 'reveal':
                    $path = storage_path('app/last-export.json');
                    if (!is_file($path)) throw new \RuntimeException('Export a WAV first.');
                    Shell::showInFolder(json_decode(file_get_contents($path), true, flags: JSON_THROW_ON_ERROR)['path']);
                    return response()->json(['ok' => true]);
                case 'recovery-folder':
                    if (!is_dir($root)) mkdir($root, 0700, true);
                    Shell::openFile($root);
                    return response()->json(['ok' => true]);
                case 'diagnostics':
                    return response()->json(['php' => PHP_VERSION, 'storage' => storage_path(), 'projectRoot' => $root]);
                default: abort(404);
            }
        } catch (\Throwable $e) { return response()->json(['message' => $e->getMessage()], 422); }
    }

    protected function askWhereToExport(): ?string
    {
        $path = Dialog::new()->asSheet('main')->title('Export WAV')->filter('WAV audio', ['wav'])->save();

        return is_string($path) && $path !== '' ? $path : null;
    }
}
