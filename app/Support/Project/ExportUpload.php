<?php

declare(strict_types=1);

namespace App\Support\Project;

use RuntimeException;

/**
 * An export on its way from the desktop window to the file the person chose (Night 27).
 *
 * It arrives in pieces, because PHP holds a whole request in memory: a set of stems is
 * hundreds of megabytes, and an arrangement's WAV passes the old 128 MB limit at about
 * eleven minutes. The pieces wait in one private file, which is never what an earlier
 * export left behind: a new upload clears those.
 */
final class ExportUpload
{
    public const MAX_PART = 16 * 1024 * 1024;

    /** What the WAV and ZIP the app writes can describe. */
    public const MAX_SIZE = 0xFFFFFFFF;

    public function __construct(private readonly string $root) {}

    /** Before a long render: room for the upload, once what an abandoned one left is gone. */
    public function room(int $bytes): void
    {
        $this->clear();
        DiskRoom::need($this->root, $bytes);
    }

    private function clear(): void
    {
        foreach (glob($this->root.'/*.part') ?: [] as $old) @unlink($old);
    }

    public function add(string $id, int $offset, string $bytes): void
    {
        $part = $this->path($id);
        if ($bytes === '' || strlen($bytes) > self::MAX_PART) throw new RuntimeException('That piece of the export is not a size the app sends.');
        if ($offset + strlen($bytes) > self::MAX_SIZE) throw new RuntimeException('That export is too large to save.');
        if ($offset === 0) {
            if (!is_dir($this->root) && !mkdir($this->root, 0700, true) && !is_dir($this->root)) throw new RuntimeException('Cannot make room for the export.');
            $this->clear();
        }
        clearstatcache(true, $part);
        if ((is_file($part) ? filesize($part) : 0) !== $offset) throw new RuntimeException('The export arrived out of order. Try again.');
        DiskRoom::append($part, $bytes);
    }

    /**
     * Check that all of it arrived, and what it is.
     *
     * @return 'wav'|'zip'
     */
    public function finish(string $id, int $size): string
    {
        $part = $this->path($id);
        clearstatcache(true, $part);
        if (!is_file($part) || filesize($part) !== $size) throw new RuntimeException('The export did not arrive whole. Try again.');
        $head = (string) file_get_contents($part, length: 12);
        if (str_starts_with($head, 'RIFF') && substr($head, 8, 4) === 'WAVE') return 'wav';
        if (str_starts_with($head, "PK\x03\x04")) return 'zip';
        throw new RuntimeException('That export is neither a WAV nor a ZIP.');
    }

    public function saveTo(string $id, string $path): void
    {
        DiskRoom::need(dirname(is_link($path) ? (realpath($path) ?: $path) : $path), (int) filesize($this->path($id)));
        ProjectFiles::copyToChosenFile($this->path($id), $path);
    }

    public function discard(string $id): void
    {
        if (is_file($this->path($id))) @unlink($this->path($id));
    }

    private function path(string $id): string
    {
        if (!preg_match('/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/Di', $id)) throw new RuntimeException('Invalid export ID.');

        return $this->root.'/'.strtolower($id).'.part';
    }
}
