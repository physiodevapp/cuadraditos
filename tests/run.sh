#!/bin/sh
# Pruebas locales: genera el código de despliegue, lo «despliega» en /tmp/up y prueba la API.
set -e
cd "$(dirname "$0")/.."
python3 tools/deploy_script.py >/dev/null
node tests/bundle.mjs
node --no-warnings tests/api.test.mjs /tmp/up
