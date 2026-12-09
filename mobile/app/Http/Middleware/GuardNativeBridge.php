<?php

declare(strict_types=1);

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Routing\Route;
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

    /** NativePHP Mobile's bridge route (vendor/nativephp/mobile/routes/api.php). */
    private const BRIDGE_URI = '_native/api/call';

    public function handle(Request $request, Closure $next): Response
    {
        // Read the method once, before anything else does. Symfony caches POST and
        // only then throws on a malformed override (`_method=POST1`), so a later
        // read would see POST and route to the bridge. An unreadable request is
        // refused here, never passed on (Night 17, CodeRabbit on PR #24).
        try {
            $request->getMethod();
            $isBridgeCall = $this->isBridgeCall($request);
        } catch (\Throwable) {
            return $this->refuse(400, 'AMBIGUOUS_REQUEST', 'bckgrnd-msc refuses a request it cannot read unambiguously.');
        }

        if (! $isBridgeCall) {
            return $next($request);
        }

        $method = $request->input('method');
        if (is_string($method) && in_array($method, self::ALLOWED, true) && $request->isMethod('POST')) {
            return $next($request);
        }

        return $this->refuse(403, 'NOT_FROM_THE_PAGE', 'bckgrnd-msc does not let the page call native functions directly.');
    }

    /**
     * Whether any route to NativePHP's call controller matches this request's path,
     * whatever its HTTP method. The router's own validators decide (URI, host,
     * scheme), not a string compare, so percent-encoding, doubled slashes or case
     * can't reach the controller past this check. Ignoring the method means a
     * method override, a verb the route doesn't list or one the router answers
     * itself (OPTIONS) is still the guard's to refuse. Errors propagate to handle(),
     * which refuses: the guard fails closed.
     */
    private function isBridgeCall(Request $request): bool
    {
        foreach (app('router')->getRoutes()->getRoutes() as $route) {
            if ($this->routesToTheBridge($route) && $route->matches($request, false)) {
                return true;
            }
        }

        return false;
    }

    /**
     * By controller class, or by NativePHP's URI for it, so a renamed or wrapped
     * controller in a later NativePHP release is still the guard's (Night 17 review).
     */
    private function routesToTheBridge(Route $route): bool
    {
        if (trim($route->uri(), '/') === self::BRIDGE_URI) {
            return true;
        }
        $uses = $route->getAction('uses');
        $class = is_string($uses) ? explode('@', $uses)[0] : (string) $route->getAction('controller');

        return ltrim($class, '\\') === NativeCallController::class
            || ltrim((string) $route->getControllerClass(), '\\') === NativeCallController::class;
    }

    private function refuse(int $status, string $code, string $message): Response
    {
        return response()->json(['status' => 'error', 'code' => $code, 'message' => $message], $status);
    }
}
