<?php

declare(strict_types=1);

namespace App\Support\Project;

/**
 * An optional, project-global engine setting held in one contract file, as PHP reads it:
 * the mix bus compressor ({@see Dynamics}) and the kick sidechain ({@see Sidechain}).
 *
 * The contract is the one definition of the keys, their order and their ranges; this
 * class never restates them. Mirrors `projectSetting()` in
 * `frontend/lib/project-setting.ts`: the same rules and the same messages, so both
 * readers refuse the same documents the same way.
 */
abstract class ProjectSetting
{
    /** The project field, and its contract's file name. */
    protected const NAME = '';

    /** @var array<string, array<string, mixed>> */
    private static array $contracts = [];

    /** @return array<string, mixed> */
    public static function contract(): array
    {
        return self::$contracts[static::NAME] ??= json_decode(
            (string) file_get_contents(dirname(__DIR__, 3).'/contracts/'.static::NAME.'.json'), true, 32, JSON_THROW_ON_ERROR,
        );
    }

    /**
     * Read the field strictly: every key in the contract's `vector`, no other, `enabled`
     * a boolean, each choice one of its options and every value a finite number in its
     * range. Nothing is clamped.
     *
     * @return array<string, bool|int|float|string>
     */
    public static function read(mixed $raw): array
    {
        $name = static::NAME;
        $fail = static fn (string $why): never => throw new \InvalidArgumentException("{$name} {$why}");
        if (! is_array($raw) || ($raw !== [] && array_is_list($raw))) {
            $fail('must be an object.');
        }
        $keys = static::contract()['vector'];
        $unknown = array_values(array_diff(array_map('strval', array_keys($raw)), $keys));
        if ($unknown !== []) {
            sort($unknown, SORT_STRING);
            $fail("has an unknown key: {$unknown[0]}.");
        }
        foreach ($keys as $key) {
            if (! array_key_exists($key, $raw)) {
                $fail("is missing {$key}.");
            }
        }
        if (! is_bool($raw['enabled'])) {
            $fail('enabled must be true or false.');
        }
        $of = static fn (string $kind): array => array_filter(static::contract()['parameters'], static fn (array $p): bool => $p['kind'] === $kind);
        foreach ($of('choice') as $choice) {
            if (! in_array($raw[$choice['id']], $choice['options'], true)) {
                $fail("{$choice['id']} must be ".implode(' or ', $choice['options']).'.');
            }
        }
        foreach ($of('continuous') as $spec) {
            $v = $raw[$spec['id']];
            if ((! is_int($v) && ! is_float($v)) || ! is_finite((float) $v) || $v < $spec['min'] || $v > $spec['max']) {
                $fail("{$spec['id']} must be a number from ".self::number($spec['min']).' to '.self::number($spec['max']).'.');
            }
        }
        // The contract's order, so PHP and the UI serialize the same.
        $ordered = [];
        foreach ($keys as $key) {
            $ordered[$key] = $raw[$key];
        }

        return $ordered;
    }

    /** A number as JavaScript's template strings print it (0.1, -60, 1000). */
    private static function number(int|float $n): string
    {
        return json_encode($n, JSON_THROW_ON_ERROR);
    }
}
