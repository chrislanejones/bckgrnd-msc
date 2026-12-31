<?php

declare(strict_types=1);

namespace App\Http\Controllers;

use App\Support\Project\DiskRoom;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Native\Mobile\Facades\Share;
use Smronju\NativephpDocumentPicker\Facades\DocumentPicker;

/**
 * Files in and out of the phone app.
 *
 * NativePHP's Android WebView has no file chooser (no onShowFileChooser) and no
 * download handler, so `<input type="file">` and `<a download>` do nothing there.
 * public/mobile-shell.js stands in for both and calls these routes:
 *
 *   in:  pick() opens the system document picker; the chosen file's copy arrives as
 *        a DocumentPicked native event, and picked() reads it back as text.
 *   out: the page uploads the bytes in chunks (the WebView's body bridge caps one
 *        request at 16 MB), finish() names the file in storage/app/outbox, and
 *        share() or save() hands it to the share sheet or the system Save dialog.
 *
 * The page keeps its own validation: an imported project, take or arrangement is
 * read by the same code as in a browser.
 */
final class MobileFileController
{
    /** Largest file read back in: the same cap as the desktop's Open. */
    private const MAX_IN = 16 * 1024 * 1024;

    /** Largest file sent out: about an hour of 48 kHz stereo 16-bit WAV. */
    private const MAX_OUT = 768 * 1024 * 1024;

    /** One upload chunk, under the 16 MB the WebView's body bridge allows. */
    private const MAX_CHUNK = 8 * 1024 * 1024;

    /** Outbox files older than this are removed when the next one starts. */
    private const OUTBOX_TTL = 86400;

    public function pick(): JsonResponse
    {
        // Any type: Android file managers label a .json download inconsistently
        // (application/json, text/plain, application/octet-stream). The page validates.
        DocumentPicker::pick([\Smronju\NativephpDocumentPicker\DocumentPicker::ANY_TYPE]);

        return response()->json(['ok' => true]);
    }

    public function picked(Request $request): JsonResponse
    {
        $path = (string) $request->query('path', '');
        abort_if($path === '' || str_contains($path, "\0"), 404);
        $real = realpath($path);
        abort_unless($real !== false && is_file($real) && self::isPickedCopy($real), 404);
        abort_if(filesize($real) > self::MAX_IN, 413, 'That file is over 16 MB.');
        $text = (string) file_get_contents($real);
        @unlink($real);
        abort_unless(mb_check_encoding($text, 'UTF-8'), 422, 'That file is not text.');

        return response()->json(['name' => basename($real), 'text' => $text]);
    }

    /** Asked before a long render: the outbox copy, then the copy Save to device makes. */
    public function room(Request $request): JsonResponse
    {
        $data = $request->validate(['bytes' => 'required|integer|min:1']);
        try {
            DiskRoom::need(storage_path('app/outbox'), $data['bytes']);
        } catch (\RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 507);
        }

        return response()->json(['ok' => true]);
    }

    /** An upload that failed part way: nothing of it stays. */
    public function discard(string $id): JsonResponse
    {
        self::clear($this->upload($id));

        return response()->json(['ok' => true]);
    }

    public function chunk(Request $request, string $id): JsonResponse
    {
        $dir = $this->upload($id);
        $part = $dir.'/upload.part';
        $offset = (int) $request->query('offset', '0');
        if ($offset === 0) {
            $this->prune();
            if (! is_dir($dir)) {
                mkdir($dir, 0700, true);
            }
            file_put_contents($part, '');
        }
        abort_unless(is_file($part), 404);
        clearstatcache(true, $part);
        abort_unless(filesize($part) === $offset, 409, 'Upload out of order.');
        $bytes = $request->getContent();
        abort_if(strlen($bytes) > self::MAX_CHUNK, 413);
        abort_if($offset + strlen($bytes) > self::MAX_OUT, 413, 'That file is too large to save.');
        try {
            DiskRoom::append($part, $bytes);
        } catch (\RuntimeException $e) {
            self::clear($dir);

            return response()->json(['message' => $e->getMessage()], 507);
        }

        return response()->json(['size' => $offset + strlen($bytes)]);
    }

    public function finish(Request $request, string $id): JsonResponse
    {
        $data = $request->validate(['name' => 'required|string|max:200', 'size' => 'required|integer|min:0']);
        $dir = $this->upload($id);
        $part = $dir.'/upload.part';
        abort_unless(is_file($part), 404);
        clearstatcache(true, $part);
        abort_unless(filesize($part) === $data['size'], 409, 'The upload is incomplete.');
        $name = self::safeName($data['name']);
        rename($part, $dir.'/'.$name);

        return response()->json(['name' => $name]);
    }

    public function share(string $id): JsonResponse
    {
        $file = $this->finished($id);
        Share::file(basename($file), '', $file);

        return response()->json(['ok' => true]);
    }

    public function save(string $id): JsonResponse
    {
        $file = $this->finished($id);
        DocumentPicker::save($file, basename($file), self::mimeOf($file));

        return response()->json(['ok' => true]);
    }

    /**
     * Whether a path is the document picker's copy of a chosen file, and nothing else
     * the app can read. Android copies into <cache>/picked-documents/; iOS hands over
     * its own copy in tmp/<bundle>-Inbox/. Never the app's code or storage.
     */
    public static function isPickedCopy(string $real): bool
    {
        foreach ([base_path(), storage_path()] as $own) {
            $own = realpath($own) ?: $own;
            if ($real === $own || str_starts_with($real, $own.DIRECTORY_SEPARATOR)) {
                return false;
            }
        }

        return (bool) preg_match('#/(cache/picked-documents|tmp/[^/]+-Inbox)/[^/]+$#', $real);
    }

    /** A file name with no path in it, and nothing a share target could trip on. */
    public static function safeName(string $name): string
    {
        $name = basename(str_replace('\\', '/', $name));
        $name = preg_replace('/[^\w.\- ()]+/u', '-', $name) ?? '';
        $name = trim($name, " .-");

        if ($name === '' || $name === 'upload.part') return 'bckgrnd-export';
        // A long name loses its middle, never its extension: the phone opens a file by it.
        $end = preg_match('/(\.bckgrnd)?\.\w{1,8}$/', $name, $found) ? $found[0] : '';

        return Str::limit(substr($name, 0, strlen($name) - strlen($end)), 120 - strlen($end), '').$end;
    }

    private static function mimeOf(string $file): string
    {
        return match (strtolower(pathinfo($file, PATHINFO_EXTENSION))) {
            'wav' => 'audio/wav',
            'zip' => 'application/zip',
            'json' => 'application/json',
            default => 'application/octet-stream',
        };
    }

    private function upload(string $id): string
    {
        abort_unless(Str::isUuid($id), 404);

        return storage_path('app/outbox/'.strtolower($id));
    }

    private function finished(string $id): string
    {
        $dir = $this->upload($id);
        $files = array_values(array_filter(glob($dir.'/*') ?: [], fn ($f) => is_file($f) && basename($f) !== 'upload.part'));
        abort_unless(count($files) === 1, 404);

        return $files[0];
    }

    private static function clear(string $dir): void
    {
        array_map('unlink', glob($dir.'/*') ?: []);
        if (is_dir($dir)) {
            @rmdir($dir);
        }
    }

    /**
     * Old exports go when a new one starts; the share sheet has long finished with them. So
     * does an upload nobody finished: the page sends one at a time.
     */
    private function prune(): void
    {
        foreach (glob(storage_path('app/outbox/*'), GLOB_ONLYDIR) ?: [] as $dir) {
            if (is_file($dir.'/upload.part') || filemtime($dir) < time() - self::OUTBOX_TTL) {
                self::clear($dir);
            }
        }
    }
}
