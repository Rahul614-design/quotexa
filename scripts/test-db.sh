#!/usr/bin/env bash
# Rebuilds a disposable Postgres database for the SQL security tests.
# Usage: DATABASE_ADMIN_URL=postgres://postgres@localhost:5432/postgres scripts/test-db.sh
# Prints the TEST_DATABASE_URL to use. Works with plain PostgreSQL 15+ (the shim
# stands in for Supabase's auth and storage schemas). Never point it at production.
set -euo pipefail
ADMIN_URL="${DATABASE_ADMIN_URL:-postgres://postgres@localhost:5432/postgres}"
DB="${TEST_DB_NAME:-quotexa_test}"
DIR="$(cd "$(dirname "$0")/.." && pwd)"
psql "$ADMIN_URL" -v ON_ERROR_STOP=1 -q -c "drop database if exists $DB" -c "create database $DB"
TEST_URL="${ADMIN_URL%/*}/$DB"
psql "$TEST_URL" -v ON_ERROR_STOP=1 -q -f "$DIR/supabase/tests/support/supabase_shim.sql"
for f in "$DIR"/supabase/migrations/*.sql; do psql "$TEST_URL" -v ON_ERROR_STOP=1 -q -f "$f"; done
psql "$TEST_URL" -v ON_ERROR_STOP=1 -q -f "$DIR/supabase/seed.sql"
echo "$TEST_URL"
