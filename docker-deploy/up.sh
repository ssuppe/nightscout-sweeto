#!/usr/bin/env bash
set -euo pipefail
if [ ! -f nightscout-sweeto.env ]; then
  cp nightscout-sweeto.env.example nightscout-sweeto.env
  echo "Created nightscout-sweeto.env from example — edit it to configure Nurse Mode."
fi
docker compose up -d
echo "Nightscout Sweeto is running at http://localhost:8121/"
