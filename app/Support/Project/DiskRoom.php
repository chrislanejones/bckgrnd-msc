<?php

declare(strict_types=1);

namespace App\Support\Project;

use RuntimeException;

/** Whether a large export fits on the disk, asked before the work and before each copy (Night 28). */
final class DiskRoom
{
    /** Left free for everything else: projects still have to save. */
    public const SPARE = 64 * 1024 * 1024;

    /** Throws when `$bytes` won't fit in `$dir`, or in the nearest folder above it that exists. */
    public static function need(string $dir, int $bytes): void
    {
        while (!is_dir($dir) && dirname($dir) !== $dir) $dir = dirname($dir);
        $free = @disk_free_space($dir);
        // Unknown isn't full: the write itself still reports a disk that is.
        if ($free === false || $free >= $bytes + self::SPARE) return;
        throw new RuntimeException(sprintf('Not enough disk space: this export can need %s and %s is free. Free some space, then export again.', self::size($bytes), self::size((int) $free)));
    }

    /** Append a piece whole, or take the file away: a full disk never keeps half an export. */
    public static function append(string $file, string $bytes): void
    {
        // Laravel turns the warning a full disk raises into an exception, so silence it here.
        if (@file_put_contents($file, $bytes, FILE_APPEND | LOCK_EX) === strlen($bytes)) return;
        @unlink($file);
        throw new RuntimeException('The disk is full. Free some space, then export again.');
    }

    private static function size(int $bytes): string
    {
        return $bytes >= 1 << 30 ? sprintf('%.1f GB', $bytes / (1 << 30)) : sprintf('%d MB', max(1, (int) round($bytes / (1 << 20))));
    }
}
