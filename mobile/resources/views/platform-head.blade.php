{{-- Included by the shared page (resources/views/app.blade.php, @includeIf) in the
     mobile shell only. Marks the page as the phone app, lets it draw under the system
     bars (Android sends the insets as --inset-* variables; iOS as env()), and loads the
     WebView's file chooser and download stand-ins. --}}
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="bckgrnd-shell" content="mobile">
<script type="module" src="/mobile-shell.js?v={{ @filemtime(public_path('mobile-shell.js')) ?: 0 }}"></script>
