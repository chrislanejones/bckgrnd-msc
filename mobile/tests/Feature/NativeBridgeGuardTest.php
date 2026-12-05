<?php

declare(strict_types=1);

namespace Tests\Feature;

use App\Http\Middleware\GuardNativeBridge;
use Tests\TestCase;

/**
 * The page can't call native functions itself (Mobile Night 4). DocumentPicker.Save
 * takes any source path, so the page's door to the bridge is closed; PHP's own
 * in-process calls, made after MobileFileController confines the path, don't use it.
 */
final class NativeBridgeGuardTest extends TestCase
{
    public function test_the_page_cannot_ask_the_picker_to_save_an_app_secret(): void
    {
        $this->postJson('/_native/api/call', [
            'method' => 'DocumentPicker.Save',
            'params' => ['source_path' => base_path('.env'), 'suggested_name' => 'env.txt'],
        ])->assertForbidden()->assertJson(['status' => 'error', 'code' => 'NOT_FROM_THE_PAGE']);
    }

    public function test_every_bridge_method_is_closed_to_the_page_by_default(): void
    {
        $this->assertSame([], GuardNativeBridge::ALLOWED);

        foreach (['DocumentPicker.Pick', 'Share.File', 'File.Copy', 'Device.Vibrate', '', 'AsyncTask.Dispatch'] as $method) {
            $this->postJson('/_native/api/call', ['method' => $method, 'params' => []])
                ->assertForbidden();
        }
        $this->postJson('/_native/api/call', ['params' => []])->assertForbidden();
    }

    public function test_spellings_the_router_accepts_are_refused_too(): void
    {
        foreach (['/_native/api/call/', '/_native/api/%63all', '/_native//api/call'] as $uri) {
            $response = $this->postJson($uri, ['method' => 'DocumentPicker.Save', 'params' => ['source_path' => '/']]);
            // Either the router doesn't reach the controller at all, or the guard refuses.
            $this->assertContains($response->status(), [403, 404, 405], $uri.' answered '.$response->status());
            $this->assertNotSame('success', $response->json('status'), $uri);
        }
    }

    public function test_the_rest_of_the_app_is_untouched(): void
    {
        $this->get('/')->assertOk();
        $this->getJson('/api/tracks')->assertOk();
        // NativePHP's signed device events still reach PHP (the guard is for calls only).
        $this->assertNotSame(403, $this->postJson('/_native/api/events', [])->status());
    }
}
