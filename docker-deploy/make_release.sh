#!/usr/bin/env bash
set -euo pipefail
mkdir -p releases
STAMP=$(date +%Y%m%d-%H%M%S)
OUT="releases/${STAMP}-deployment.zip"
zip -j "$OUT" docker-compose.yml nightscout-sweeto.env.example up.sh down.sh README.md
echo "Created $OUT"
