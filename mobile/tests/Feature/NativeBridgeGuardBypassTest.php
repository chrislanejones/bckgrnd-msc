<?php

declare(strict_types=1);

namespace Tests\Feature;

use Native\Mobile\Testing\FakeBridge;
use Tests\TestCase;

/**
 * Night 17 regression tests for the bridge guard (CodeRabbit, PR #24, critical).
 *
 * Symfony's Request::getMethod() caches POST and only then throws on a malformed
 * method override. The Night 15B guard caught that throw as "not a bridge call",
 * so dispatch, reading the cached POST, reached NativeCallController. These tests
 * run with NativePHP's FakeBridge on, so a request that gets past the guard reaches
 * the bridge and the assertion sees the call. A status code alone wouldn't prove it.
 */
final class NativeBridgeGuardBypassTest extends TestCase
{
    private FakeBridge $bridge;

    private const EXFILTRATE = ['method' => 'DocumentPicker.Save', 'params' => ['source_path' => '/app/.env', 'suggested_name' => 'env.txt']];

    protected function setUp(): void
    {
        parent::setUp();
        $this->bridge = FakeBridge::enable();
    }

    protected function tearDown(): void
    {
        FakeBridge::disable();
        parent::tearDown();
    }

    private function assertBridgeNotReached(string $case, int $status): void
    {
        $this->assertNotContains($status, [200, 201, 204], $case.' answered '.$status);
        $this->bridge->assertNotCalled('DocumentPicker.Save');
        $this->assertSame([], $this->bridge->callsTo('DocumentPicker.Save'), $case);
    }

    /** The reported trigger, and other overrides Symfony refuses only after caching POST. */
    public function test_a_malformed_method_override_does_not_open_the_bridge(): void
    {
        foreach (['POST1', 'po st', 'P0ST', 'POST;', 'GET/', '', '-', str_repeat('A', 9).'1'] as $override) {
            $query = $this->postJson('/_native/api/call?_method='.rawurlencode($override), self::EXFILTRATE);
            $this->assertBridgeNotReached('query _method='.$override, $query->status());

            $body = $this->postJson('/_native/api/call', self::EXFILTRATE + ['_method' => $override]);
            $this->assertBridgeNotReached('body _method='.$override, $body->status());

            $header = $this->postJson('/_native/api/call', self::EXFILTRATE, ['X-HTTP-Method-Override' => $override]);
            $this->assertBridgeNotReached('header override='.$override, $header->status());
        }
    }

    /** A malformed override is refused as a bad request, not passed on, wherever it is sent. */
    public function test_a_malformed_override_is_refused_outright(): void
    {
        $this->postJson('/_native/api/call?_method=POST1', self::EXFILTRATE)
            ->assertStatus(400)->assertJson(['code' => 'AMBIGUOUS_REQUEST']);
        $this->postJson('/api/presets?_method=DELETE1', [])
            ->assertStatus(400)->assertJson(['code' => 'AMBIGUOUS_REQUEST']);
    }

    /** Well-formed overrides to other methods, and other verbs sent directly. */
    public function test_any_method_to_the_bridge_path_is_refused(): void
    {
        foreach (['PUT', 'PATCH', 'DELETE', 'GET', 'HEAD', 'OPTIONS', 'post', 'Put'] as $override) {
            $r = $this->postJson('/_native/api/call?_method='.$override, self::EXFILTRATE);
            $this->assertBridgeNotReached('override '.$override, $r->status());
            $r = $this->postJson('/_native/api/call', self::EXFILTRATE, ['X-HTTP-Method-Override' => $override]);
            $this->assertBridgeNotReached('header '.$override, $r->status());
        }
        foreach (['PUT', 'PATCH', 'DELETE', 'GET', 'OPTIONS'] as $verb) {
            $r = $this->json($verb, '/_native/api/call', self::EXFILTRATE);
            $this->assertBridgeNotReached($verb, $r->status());
        }
        // The guard owns the path: whatever the verb, the answer is its 403.
        $this->json('PUT', '/_native/api/call', self::EXFILTRATE)->assertForbidden();
        $this->postJson('/_native/api/call?_method=PATCH', self::EXFILTRATE)->assertForbidden();
    }

    public function test_spellings_of_the_bridge_path_do_not_reach_the_bridge(): void
    {
        $spellings = [
            '/_native/api/call', '/_native/api/call/', '/_native/api/%63all', '/_native//api/call',
            '/_native/api/call?method=DocumentPicker.Save', '/_native/api/./call', '/_native/api/x/../call',
            '/_NATIVE/API/CALL', '/_native/api/call%2F', '/_native%2Fapi%2Fcall', '/index.php/_native/api/call',
            '//_native/api/call', '/_native/api/call;x', '/_native/api/call%00', '/_native/api/c%61ll/',
        ];
        foreach ($spellings as $uri) {
            $r = $this->postJson($uri, self::EXFILTRATE);
            $this->assertBridgeNotReached($uri, $r->status());
        }
    }

    /** A later NativePHP that renames or wraps the controller keeps the same URI: still guarded. */
    public function test_the_bridge_uri_is_guarded_whatever_handles_it(): void
    {
        $reached = false;
        \Illuminate\Support\Facades\Route::post('_native/api/call', function () use (&$reached) {
            $reached = true;

            return response()->json(['status' => 'success']);
        });
        $this->postJson('/_native/api/call', self::EXFILTRATE)->assertForbidden();
        $this->assertFalse($reached);
    }

    /** The method name can't be smuggled through the query while the body says something else. */
    public function test_a_query_string_method_is_refused_too(): void
    {
        $r = $this->postJson('/_native/api/call?method=DocumentPicker.Save&params[source_path]=/app/.env', []);
        $this->assertBridgeNotReached('query method', $r->status());
        $r->assertForbidden();
    }

    /** PHP's own calls, made in process after the outbox has confined the path, still go through. */
    public function test_in_process_calls_from_php_still_reach_the_bridge(): void
    {
        $this->postJson('/api/mobile/files/pick')->assertOk();
        $this->bridge->assertCalled('DocumentPicker.Pick');
        $this->bridge->assertNotCalled('DocumentPicker.Save');
    }

    /** Signed device events are not bridge calls and still reach NativePHP. */
    public function test_device_events_and_the_app_are_untouched(): void
    {
        $this->assertNotContains($this->postJson('/_native/api/events', [])->status(), [400, 403]);
        $this->getJson('/api/health')->assertOk();
        $this->getJson('/api/tracks')->assertOk();
    }
}
