<?php

declare(strict_types=1);

namespace Tests\Feature;

use Tests\TestCase;

/**
 * The Blade page shell is shared with the mobile shell (mobile/scripts/sync-shared.mjs),
 * which runs under NativePHP Mobile: that also sets nativephp-internal.running, but has
 * no desktop file bridge. The token must follow nativephp/desktop, not "running".
 */
final class PageShellTest extends TestCase
{
    public function test_the_desktop_shell_gets_the_file_bridge_token(): void
    {
        config(['nativephp-internal.running' => true, 'nativephp-internal.secret' => 'secret']);

        $this->get('/')->assertOk()->assertSee(
            '<meta name="bckgrnd-native-token" content="'.hash_hmac('sha256', 'bckgrnd-projects', 'secret').'">',
            false,
        );
    }

    public function test_a_plain_server_gets_no_token(): void
    {
        config(['nativephp-internal.running' => false]);

        $this->get('/')->assertOk()->assertDontSee('bckgrnd-native-token', false);
    }

    public function test_web_and_desktop_are_never_marked_as_the_phone_app(): void
    {
        // The mobile shell adds a platform-head view; the root has none, so nothing changes here.
        $this->get('/')->assertOk()->assertDontSee('bckgrnd-shell', false)->assertDontSee('mobile-shell.js', false);
    }
}
