<?php

declare(strict_types=1);

namespace App\Support\Project;

/**
 * A project's harmony (version 5), as PHP reads it.
 *
 * `contracts/harmony.json` holds the keys, scales, progression lengths and every
 * library track's own progression; this class reads them from there and never
 * restates them. Mirrors `readHarmony()` in `frontend/lib/harmony.ts`; the contract
 * fixtures hold both readers to the same answers.
 *
 * PHP only validates and keeps the record. The notes a harmony moves are already in
 * the project's patterns (the browser writes them), so nothing here plays anything.
 */
final class Harmony
{
    /** @var array<string, mixed>|null */
    private static ?array $registry = null;

    /** @return array<string, mixed> */
    public static function registry(): array
    {
        if (self::$registry === null) {
            $path = dirname(__DIR__, 3).'/contracts/harmony.json';
            self::$registry = json_decode((string) file_get_contents($path), true, 32, JSON_THROW_ON_ERROR);
        }

        return self::$registry;
    }

    /** Whether a library track records its own progression. */
    public static function hasTrack(string $trackId): bool
    {
        return array_key_exists($trackId, self::registry()['tracks']);
    }

    /**
     * Read `harmony` strictly: exactly `key` (0..11), `scale`, `bars` (4 or 8) and
     * `chords` (one degree, 1..7, per bar).
     *
     * @return array{key: int, scale: string, bars: int, chords: list<int>}
     */
    public static function read(mixed $raw): array
    {
        $fail = static function (string $why): never {
            throw new \InvalidArgumentException("Harmony is malformed: {$why}");
        };
        if (! is_array($raw) || ($raw !== [] && array_is_list($raw))) {
            $fail('expected an object');
        }
        $keys = array_keys($raw);
        sort($keys);
        if ($keys !== ['bars', 'chords', 'key', 'scale']) {
            $fail('must have exactly key, scale, bars and chords');
        }
        if (! is_int($raw['key']) || $raw['key'] < 0 || $raw['key'] > 11) {
            $fail('key must be a whole number from 0 to 11');
        }
        $scales = array_keys(self::registry()['scales']);
        if (! is_string($raw['scale']) || ! in_array($raw['scale'], $scales, true)) {
            $fail('scale must be one of '.implode(', ', $scales));
        }
        $lengths = self::registry()['lengths'];
        if (! is_int($raw['bars']) || ! in_array($raw['bars'], $lengths, true)) {
            $fail('bars must be one of '.implode(', ', $lengths));
        }
        if (! is_array($raw['chords']) || ! array_is_list($raw['chords']) || count($raw['chords']) !== $raw['bars']) {
            $fail('chords must hold one degree per bar');
        }
        foreach ($raw['chords'] as $c) {
            if (! is_int($c) || $c < 1 || $c > 7) {
                $fail('every chord must be a degree from 1 to 7');
            }
        }

        return ['key' => $raw['key'], 'scale' => $raw['scale'], 'bars' => $raw['bars'], 'chords' => array_values($raw['chords'])];
    }
}
