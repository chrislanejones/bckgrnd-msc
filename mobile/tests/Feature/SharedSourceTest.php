<?php

declare(strict_types=1);

namespace Tests\Feature;

use Tests\TestCase;

/**
 * The shell must not drift from the shared app: every root API route is served
 * here unless it is desktop-only, and the synced copies match their originals.
 */
final class SharedSourceTest extends TestCase
{
    /** Root API routes the phone deliberately does not have. */
    private const DESKTOP_ONLY = [
        'POST /native/projects/{action}', // native Open/Save dialogs; nativephp/desktop
    ];

    protected function setUp(): void
    {
        parent::setUp();
        if (! is_file(self::repositoryRoot().'/routes/api.php')) {
            $this->markTestSkipped('Not inside the bckgrnd-msc checkout.');
        }
    }

    public function test_every_shared_api_route_is_served_by_the_mobile_shell(): void
    {
        preg_match_all("/Route::(get|post|put|patch|delete)\\('([^']+)'/", (string) file_get_contents(self::repositoryRoot().'/routes/api.php'), $m, PREG_SET_ORDER);
        $this->assertNotEmpty($m);

        $mobile = collect(app('router')->getRoutes()->getRoutes())
            ->flatMap(fn ($route) => array_map(fn ($verb) => $verb.' /'.$route->uri(), $route->methods()))
            ->all();

        foreach ($m as [, $verb, $uri]) {
            $key = strtoupper($verb).' '.$uri;
            if (in_array($key, self::DESKTOP_ONLY, true)) {
                continue;
            }
            $this->assertContains(strtoupper($verb).' /api'.$uri, $mobile, "Root API route {$key} is not served by mobile/routes/api.php.");
        }
    }

    public function test_synced_files_match_the_repository_root(): void
    {
        $root = self::repositoryRoot();
        $script = (string) file_get_contents(base_path('scripts/sync-shared.mjs'));
        $block = substr($script, (int) strpos($script, 'export const SHARED'));
        $block = substr($block, 0, (int) strpos($block, '];'));
        preg_match_all("/\\['([^']+)', '([^']+)'\\]/", $block, $pairs, PREG_SET_ORDER);
        $this->assertNotEmpty($pairs);

        foreach ($pairs as [, $from, $to]) {
            $source = $root.'/'.$from;
            $target = base_path($to);
            $files = is_dir($source) ? $this->files($source) : [''];
            foreach ($files as $relative) {
                if (str_ends_with($relative, '.map')) {
                    continue;
                }
                $this->assertFileEquals($source.$relative, $target.$relative, "{$to}{$relative} is stale. Run composer sync.");
            }
        }
    }

    /** @return list<string> paths below $dir, each starting with '/' */
    private function files(string $dir): array
    {
        $out = [];
        $it = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($dir, \FilesystemIterator::SKIP_DOTS));
        foreach ($it as $file) {
            $out[] = substr($file->getPathname(), strlen($dir));
        }
        sort($out);

        return $out;
    }
}
