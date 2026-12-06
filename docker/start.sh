#!/bin/sh
# Container start for the web image (Dockerfile, ADR-034).
set -e
cd /app

# The app keeps no sessions or encrypted cookies (bootstrap/app.php), so a key made
# fresh on each start is enough when the host doesn't set one.
if [ -z "$APP_KEY" ]; then
  APP_KEY="$(php artisan key:generate --show --no-ansi)"
  export APP_KEY
fi

php artisan config:cache --no-ansi
php artisan route:cache --no-ansi
php artisan view:cache --no-ansi

exec frankenphp run --config /etc/caddy/Caddyfile
