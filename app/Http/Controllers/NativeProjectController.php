<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Support\Project\ExportUpload;
use App\Support\Project\ProjectFiles;
use Illuminate\Http\Request;
use Native\Desktop\Dialog;
use Native\Desktop\Facades\Shell;

class NativeProjectController
{
    /** One request: a project, or one piece of an export (ExportUpload::MAX_PART), never a whole one. */
    public const MAX_BODY = 128 * 1024 * 1024;

    public function handle(Request $request, string $action)
    {
        abort_unless(config('nativephp-internal.running'), 404);
        $secret = (string) config('nativephp-internal.secret');
        abort_unless($secret !== '' && hash_equals(hash_hmac('sha256', 'bckgrnd-projects', $secret), (string) $request->header('X-Bckgrnd-Token')), 403);
        if ($request->header('Origin')) abort_unless($request->header('Origin') === $request->getSchemeAndHttpHost(), 403);
        abort_if(strlen($request->getContent()) > self::MAX_BODY, 413);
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
                case 'export-room':
                    $data = $request->validate(['bytes' => 'required|integer|min:1']);
                    (new ExportUpload(storage_path('app/exports')))->room($data['bytes']);
                    return response()->json(['ok' => true]);
                case 'export-discard':
                    $data = $request->validate(['id' => 'required|uuid']);
                    (new ExportUpload(storage_path('app/exports')))->discard($data['id']);
                    return response()->json(['ok' => true]);
                case 'export-part':
                    $data = $request->validate(['id' => 'required|uuid', 'offset' => 'required|integer|min:0']);
                    (new ExportUpload(storage_path('app/exports')))->add($data['id'], (int) $data['offset'], $request->getContent());
                    return response()->json(['ok' => true]);
                case 'export':
                    $data = $request->validate(['id' => 'required|uuid', 'size' => 'required|integer|min:1', 'name' => 'required|string|max:200']);
                    $exports = new ExportUpload(storage_path('app/exports'));
                    try {
                        $kind = $exports->finish($data['id'], $data['size']);
                        $path = $this->askWhereToExport($kind, $data['name']);
                        if (!$path) return response()->json(['cancelled' => true]);
                        $exports->saveTo($data['id'], $path);
                    } finally { $exports->discard($data['id']); }
                    // Only for Reveal Export: the export is saved, so failing here must not say it wasn't.
                    try { ProjectFiles::atomicWrite(storage_path('app/last-export.json'), json_encode(['path' => $path], JSON_THROW_ON_ERROR)); }
                    catch (\Throwable $e) { report($e); }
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

    /** @param 'wav'|'zip' $kind */
    protected function askWhereToExport(string $kind, string $name): ?string
    {
        $dialog = Dialog::new()->asSheet('main');
        $path = $kind === 'zip'
            ? $dialog->title('Export Stems')->defaultPath($name)->filter('ZIP archive', ['zip'])->save()
            : $dialog->title('Export WAV')->filter('WAV audio', ['wav'])->save();

        return is_string($path) && $path !== '' ? $path : null;
    }
}
