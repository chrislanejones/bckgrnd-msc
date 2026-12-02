<?php

declare(strict_types=1);

namespace Tests\Feature;

use Tests\TestCase;

final class DiagnosticsTest extends TestCase
{
    public function test_the_diagnostics_page_renders_runtime_facts(): void
    {
        $this->get('/diagnostics')
            ->assertOk()
            ->assertSee('Mobile diagnostics')
            ->assertSee(PHP_VERSION)
            ->assertSee('/diagnostics.js?v=', false)
            ->assertSee('id="php-facts"', false);
    }

    public function test_facts_are_available_as_json(): void
    {
        $this->getJson('/diagnostics.json')
            ->assertOk()
            ->assertJsonPath('php', PHP_VERSION)
            ->assertJsonPath('storageWritable', true)
            ->assertJsonPath('appId', 'com.chrislanejones.bckgrndmsc')
            ->assertJsonPath('platform', 'not a device');
    }

    public function test_a_report_is_kept_in_app_storage_and_the_nonce_echoed(): void
    {
        $report = ['checks' => ['secure context' => ['ok' => true], 'audio: no late telemetry frames' => ['ok' => false, 'warn' => true]]];

        $response = $this->postJson('/diagnostics/report', ['nonce' => '0123456789abcdef', 'report' => $report]);

        $response->assertOk()->assertJsonPath('nonce', '0123456789abcdef');
        $latest = storage_path('app/diagnostics/latest.json');
        $this->assertSame($report, json_decode((string) file_get_contents($latest), true));
        @unlink(storage_path('app/'.substr($response->json('path'), strlen('storage/app/'))));
        @unlink($latest);
    }

    public function test_a_report_with_a_malformed_nonce_is_refused(): void
    {
        $this->postJson('/diagnostics/report', ['nonce' => '../../x', 'report' => ['a' => 1]])->assertUnprocessable();
    }
}
