#!/usr/bin/env bash
# Runs the API locally with variables from backend/.env
set -euo pipefail
cd "$(dirname "$0")/.."
set -a; source .env; set +a
exec go run ./cmd/server
