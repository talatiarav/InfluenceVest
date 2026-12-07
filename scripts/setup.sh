#!/usr/bin/env bash
# Creates .env from .env.example and fills in freshly generated secrets.
set -euo pipefail
cd "$(dirname "$0")/.."

if [ -f .env ]; then
  echo ".env already exists; leaving it alone. Delete it to regenerate."
  exit 0
fi
command -v openssl >/dev/null || { echo "openssl is required"; exit 1; }

cp .env.example .env
enc=$(openssl rand -hex 32)
internal=$(openssl rand -hex 24)
pgpass=$(openssl rand -hex 12)

# portable in-place edit (GNU and BSD sed)
sedi() { if sed --version >/dev/null 2>&1; then sed -i "$@"; else sed -i '' "$@"; fi; }
sedi "s|^TOKEN_ENCRYPTION_KEY=.*|TOKEN_ENCRYPTION_KEY=$enc|" .env
sedi "s|^INTERNAL_API_KEY=.*|INTERNAL_API_KEY=$internal|" .env
sedi "s|^POSTGRES_PASSWORD=.*|POSTGRES_PASSWORD=$pgpass|" .env

echo "Created .env with fresh secrets."
echo "Next:  docker compose up --build   then open http://localhost:8080"
