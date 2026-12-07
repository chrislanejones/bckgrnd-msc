<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Native\Mobile\Http\Controllers\NativeCallController;
use Symfony\Component\HttpFoundation\Response;

/**
 * The page may not call native bridge functions itself (Mobile Night 4).
 *
 * NativePHP exposes every registered bridge function to the WebView at
 * POST /_native/api/call. Its own controller refuses only `AsyncTask.*` and `Ota.*`.
 * `DocumentPicker.Save` (smronju/nativephp-document-picker 1.1.2) takes any
 * `source_path` that exists, so a script in the page could offer `.env` or the
 * database in a Save dialog. Its iOS half also joins `suggested_name` onto its
 * staging path unchecked.
 *
 * This app never calls the bridge from JavaScript. Every native call (picker, Save,
 * share sheet) is made by PHP, in process, through `nativephp_call`, after
 * MobileFileController has confined the path to the outbox. In-process calls never
 * pass through HTTP, so this gate doesn't see them. The page's calls do: the Android
 * WebView's only JavaScript interfaces are a no-op `AndroidBridge.openDrawer` and the
 * POST-body shim, which hands requests to this kernel. So the page's bridge is
 * closed by default, and a method the page needs must be named in ALLOWED.
 *
 * The page's other NativePHP route, /_native/api/events, is left alone. NativePHP
 * signs device events (NativeEventSignature), and mobile-shell.js listens for them.
 */
final class GuardNativeBridge
{
    /** Bridge methods the page may call itself. None today. */
    public const ALLOWED = [];

    public function handle(Request $request, Closure $next): Response
    {
        if (! $this->isBridgeCall($request)) {
            return $next($request);
        }

        $method = $request->input('method');
        if (is_string($method) && in_array($method, self::ALLOWED, true)) {
            return $next($request);
        }

        return response()->json([
            'status' => 'error',
            'code' => 'NOT_FROM_THE_PAGE',
            'message' => 'bckgrnd-msc does not let the page call native functions directly.',
        ], 403);
    }

    /**
     * Whether the router would send this request to NativePHP's call controller. The
     * router decides, not a string compare, so percent-encoding, doubled slashes or
     * case can't route to it past this check.
     */
    private function isBridgeCall(Request $request): bool
    {
        try {
            $route = app('router')->getRoutes()->match($request);
        } catch (\Throwable) {
            return false; // 404 or 405: the router won't reach the controller either.
        }

        return ltrim((string) $route->getControllerClass(), '\\') === NativeCallController::class;
    }
}
