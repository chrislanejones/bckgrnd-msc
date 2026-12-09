<?php

declare(strict_types=1);

namespace Tests\Feature;

use Tests\TestCase;

/**
 * The page and engine assets, as the Android WebView will ask for them.
 */
final class ShellTest extends TestCase
{
    public function test_the_shared_page_shell_renders(): void
    {
        $this->get('/')
            ->assertOk()
            ->assertSee('<div id="root"></div>', false)
            ->assertSee('/build/assets/app.js?v=', false);
    }

    public function test_a_phone_never_gets_the_desktop_file_bridge_token(): void
    {
        // NativePHP Mobile sets this, as Desktop does; the token must still stay out,
        // or the UI would call /api/native/projects, which only desktop has.
        config(['nativephp-internal.running' => true, 'nativephp-internal.secret' => 'x']);

        $this->get('/')->assertOk()->assertDontSee('bckgrnd-native-token', false);
        $this->postJson('/api/native/projects/list')->assertNotFound();
    }

    public function test_the_engine_wasm_is_served_with_the_webassembly_type(): void
    {
        $path = public_path('wasm/bckgrnd_msc_engine_bg.wasm');
        $this->assertFileExists($path, 'Run composer sync first.');

        $response = $this->get('/wasm/bckgrnd_msc_engine_bg.wasm?v=build-id');

        $response->assertOk()->assertHeader('Content-Type', 'application/wasm');
        $this->assertSame(hash_file('sha256', $path), hash('sha256', $response->streamedContent()));
    }

    public function test_vite_hashed_wasm_under_build_is_served_too(): void
    {
        $files = glob(public_path('build/assets/*.wasm')) ?: [];
        $this->assertNotEmpty($files);

        $this->get('/build/assets/'.basename($files[0]))->assertOk()->assertHeader('Content-Type', 'application/wasm');
    }

    public function test_the_wasm_route_cannot_read_outside_public_or_non_wasm_files(): void
    {
        $this->get('/wasm/missing.wasm')->assertNotFound();
        $this->get('/..%2F.env.wasm')->assertNotFound();
        $this->get('/wasm/%2E%2E/%2E%2E/composer.json%00.wasm')->assertNotFound();
        $this->get('/build-manifest')->assertNotFound();
    }

    public function test_health_reports_the_mobile_shell_and_the_library(): void
    {
        $this->getJson('/api/health')->assertOk()->assertJson(['ok' => true, 'shell' => 'mobile', 'presetsWritable' => true])
            ->assertJsonPath('tracks', fn ($n) => $n > 0);
    }
}
