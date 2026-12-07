#!/usr/bin/env bash
# Quick end-to-end check of a RUNNING stack (docker compose up, or the services run by hand).
# Usage: ./scripts/smoke-test.sh [base_url]   (default http://localhost:8080)
set -euo pipefail
BASE="${1:-http://localhost:8080}"
pass() { echo "  ok   $1"; }
fail() { echo "  FAIL $1"; exit 1; }

echo "Smoke test against $BASE"
curl -fsS "$BASE/api/deals/health" | grep -q '"status":"ok"' && pass "facilitator healthy (db + chain)" || fail "facilitator health"
curl -fsS "$BASE/api/pipeline/health" | grep -q '"status":"ok"' && pass "pipeline healthy" || fail "pipeline health"
n=$(curl -fsS "$BASE/api/pipeline/creators" | grep -o '"username"' | wc -l)
[ "$n" -ge 6 ] && pass "$n creators available" || fail "creators ($n)"
top=$(curl -fsS -X POST "$BASE/api/pipeline/match" -H 'content-type: application/json' \
  -d '{"business":{"primary_category":"Health & Fitness","aesthetic":"Natural & Earthy","likely_audience":"Millennials (25-34)","tone":"Inspirational"}}' \
  | grep -o '"influencer_username":"[^"]*"' | head -1)
[ "$top" = '"influencer_username":"ava.wellness"' ] && pass "matching ranks ava.wellness first" || fail "match ($top)"
curl -fsS "$BASE/api/deals/config" | grep -q '"dealAbi"' && pass "chain config served" || fail "config"
echo "All good."
