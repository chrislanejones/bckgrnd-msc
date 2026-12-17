<?php

declare(strict_types=1);

namespace App\Support\Project;

/**
 * A project's mix bus compressor (version 6, Night 23, ADR-037), as PHP reads it.
 *
 * `contracts/dynamics.json` is the one definition, shared with the UI
 * (`frontend/lib/dynamics.ts`), the engine's tests and the MCP. This class reads the
 * ranges from there and never restates them. Mirrors `readDynamics()`: the same rules
 * and the same messages, so both readers refuse the same documents the same way.
 */
final class Dynamics
{
    /** @var array<string, mixed>|null */
    private static ?array $contract = null;

    /** @return array<string, mixed> */
    public static function contract(): array
    {
        if (self::$contract === null) {
            $path = dirname(__DIR__, 3).'/contracts/dynamics.json';
            self::$contract = json_decode((string) file_get_contents($path), true, 32, JSON_THROW_ON_ERROR);
        }

        return self::$contract;
    }

    /**
     * Read `dynamics` strictly: every key in the contract's `vector`, no other, `enabled`
     * a boolean and every value a finite number in its range. Nothing is clamped.
     *
     * @return array<string, bool|int|float>
     */
    public static function read(mixed $raw): array
    {
        $fail = static fn (string $why): never => throw new \InvalidArgumentException($why);
        if (! is_array($raw) || ($raw !== [] && array_is_list($raw))) {
            $fail('dynamics must be an object.');
        }
        $keys = self::contract()['vector'];
        $unknown = array_values(array_diff(array_map('strval', array_keys($raw)), $keys));
        if ($unknown !== []) {
            sort($unknown, SORT_STRING);
            $fail("dynamics has an unknown key: {$unknown[0]}.");
        }
        foreach ($keys as $key) {
            if (! array_key_exists($key, $raw)) {
                $fail("dynamics is missing {$key}.");
            }
        }
        if (! is_bool($raw['enabled'])) {
            $fail('dynamics enabled must be true or false.');
        }
        $out = ['enabled' => $raw['enabled']];
        foreach (self::contract()['parameters'] as $spec) {
            if (($spec['kind'] ?? '') !== 'continuous') {
                continue;
            }
            $id = $spec['id'];
            $v = $raw[$id];
            if ((! is_int($v) && ! is_float($v)) || ! is_finite((float) $v) || $v < $spec['min'] || $v > $spec['max']) {
                $fail("dynamics {$id} must be a number from ".self::number($spec['min']).' to '.self::number($spec['max']).'.');
            }
            $out[$id] = $v;
        }
        // The contract's order, so PHP and the UI serialize the same.
        $ordered = [];
        foreach ($keys as $key) {
            $ordered[$key] = $out[$key];
        }

        return $ordered;
    }

    /** A number as JavaScript's template strings print it (0.1, -60, 1000). */
    private static function number(int|float $n): string
    {
        return json_encode($n, JSON_THROW_ON_ERROR);
    }
}
