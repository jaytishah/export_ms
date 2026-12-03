#!/usr/bin/env bash
# Cloud Run: one container runs the API and worker on private ports and the web app on Cloud Run's $PORT.
# One instance only (login throttling lives in API memory), with CPU always on for the worker.
set -euo pipefail
WEB_PORT="${PORT:-8080}"
export PORT=4000
node --enable-source-maps apps/api/dist/main.js &
node --enable-source-maps apps/api/dist/worker.js &
node_modules/.bin/next start apps/web -H 0.0.0.0 -p "$WEB_PORT" &
# If any process exits, stop the container so Cloud Run restarts all three.
wait -n
exit 1
