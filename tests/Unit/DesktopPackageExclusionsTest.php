<?php

declare(strict_types=1);

namespace Tests\Unit;

use PHPUnit\Framework\Attributes\DataProvider;
use PHPUnit\Framework\TestCase;

/**
 * NativePHP copies the project into the desktop app, skipping every path that one of
 * `cleanup_exclude_files` matches with fnmatch (no FNM_PATHNAME, so `*` also matches
 * `/`: see CopiesToBuildDirectory in nativephp/desktop). What ships is what's left.
 */
final class DesktopPackageExclusionsTest extends TestCase
{
    private static function excluded(string $path): bool
    {
        $config = require __DIR__.'/../../config/nativephp.php';
        foreach ($config['cleanup_exclude_files'] as $pattern) {
            if (fnmatch($pattern, $path)) {
                return true;
            }
        }

        return false;
    }

    /** @return iterable<string, array{string}> */
    public static function neverShips(): iterable
    {
        // Night 20: a pnpm store created inside the project (a build in a container, or
        // on another drive than the home folder) shipped 263 MB of package tarballs in
        // rc.1 and the first rc.2 build.
        yield 'project-local pnpm store' => ['.pnpm-store'];
        // Night 20: an upstream test fixture shaped like an RSA private key.
        yield "a vendor package's test files" => ['vendor/league/flysystem/test_files'];
        yield 'the phone shell (Night 19)' => ['mobile'];
        yield 'repository notes (Night 19)' => ['AGENTS.md'];
        yield 'VCS metadata' => ['.git'];
        yield "a vendor package's VCS metadata (Night 18)" => ['vendor/acme/pkg/.git'];
        yield 'the env file' => ['.env'];
        yield 'engine sources' => ['engine-core'];
        yield 'node_modules' => ['node_modules'];
    }

    /** @return iterable<string, array{string}> */
    public static function alwaysShips(): iterable
    {
        yield 'the autoloader' => ['vendor/autoload.php'];
        yield 'the engine' => ['public/wasm/bckgrnd_msc_engine_bg.wasm'];
        yield 'the build manifest' => ['public/build-manifest.json'];
        yield 'the contracts' => ['contracts/scenes.json'];
        yield 'the app code' => ['app/Http/Controllers/NativeProjectController.php'];
        yield 'the config' => ['config/nativephp.php'];
    }

    #[DataProvider('neverShips')]
    public function test_the_desktop_package_leaves_it_out(string $path): void
    {
        self::assertTrue(self::excluded($path), "$path would ship in the desktop package");
    }

    #[DataProvider('alwaysShips')]
    public function test_the_desktop_package_keeps_it(string $path): void
    {
        self::assertFalse(self::excluded($path), "$path would be left out of the desktop package");
    }
}
