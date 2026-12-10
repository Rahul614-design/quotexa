#!/usr/bin/env bash
# Applies supabase/migrations to a hosted database with the Supabase CLI.
#
#   scripts/db-migrate.sh check    read-only: connects, shows applied and pending migrations
#   scripts/db-migrate.sh deploy   applies pending migrations
#
# Target: SUPABASE_PROJECT_ID (+ SUPABASE_ACCESS_TOKEN, SUPABASE_DB_PASSWORD), or DB_URL.
#
# The live database was first created by pasting supabase/setup/quotexa-setup.sql
# into the SQL Editor, which records no migration history. On the first deploy,
# if the schema exists but the history is empty, the baseline migrations that
# the bundle contains (BASELINE below) are marked as applied instead of being
# run a second time. Nothing else is ever marked applied without running it.
set -euo pipefail

MODE="${1:-check}"
BASELINE=(20261210000100 20261210000200 20261210000300 20261210000400 20261210000500 20261210000600 20261210000700)
SB=(npx --yes supabase@3 --agent no)

if [[ -n "${DB_URL:-}" ]]; then
  TARGET=(--remote="$DB_URL")
  QTARGET=("${TARGET[@]}")
else
  : "${SUPABASE_PROJECT_ID:?SUPABASE_PROJECT_ID secret is missing}"
  : "${SUPABASE_ACCESS_TOKEN:?SUPABASE_ACCESS_TOKEN secret is missing}"
  : "${SUPABASE_DB_PASSWORD:?SUPABASE_DB_PASSWORD secret is missing}"
  TARGET=(--remote="$SUPABASE_PROJECT_ID" --password "$SUPABASE_DB_PASSWORD")
  QTARGET=(--remote="$SUPABASE_PROJECT_ID") # db query goes through the Management API (access token)
fi

json() { node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const i=s.search(/[[{]/);const j=JSON.parse(s.slice(i));console.log(eval(process.argv[1]))})' "$1"; }

fail() { # show the CLI's own message as a GitHub annotation, so it is visible on the check
  local msg; msg=$(tr '\n' ' ' < "$ERR" | sed -E 's/[[:space:]]+/ /g' | cut -c1-900)
  echo "::error::$1: ${msg:-no output}"; cat "$ERR"; exit 1
}
ERR=$(mktemp)
list=$("${SB[@]}" migration list "${TARGET[@]}" --output-format json 2>"$ERR") || fail "Could not connect to the database (check the three Supabase secrets)"
applied=$(echo "$list" | json 'j.migrations.filter(m=>m.remote).length')
pending=$(echo "$list" | json 'j.migrations.filter(m=>m.local&&!m.remote).map(m=>m.local).join(" ")')
remote_only=$(echo "$list" | json 'j.migrations.filter(m=>m.remote&&!m.local).map(m=>m.remote).join(" ")')
q=$("${SB[@]}" db query --read-only "${QTARGET[@]}" --output-format json "select to_regclass('public.organizations') is not null as ok" 2>"$ERR") || fail "Read-only schema check failed"
has_schema=$(echo "$q" | json '(Array.isArray(j)?j:j.rows)[0].ok')

echo "Connected. Schema present: $has_schema. Migrations recorded: $applied."
[[ -n "${GITHUB_ACTIONS:-}" ]] && echo "::notice::Connected to the live database. Schema present: $has_schema. Migrations recorded: $applied."
if [[ -n "$remote_only" ]]; then
  echo "::error::The database records migrations that are not in this repository: $remote_only"
  exit 1
fi

needs_baseline=false
if [[ "$applied" == "0" && "$has_schema" == "true" ]]; then
  needs_baseline=true
  echo "History is empty but the schema exists (created by the setup bundle): baseline ${BASELINE[*]} will be marked as applied."
  for v in "${BASELINE[@]}"; do pending=${pending//$v/}; done
fi
pending=$(echo $pending)
echo "Pending migrations: ${pending:-none}"
[[ -n "${GITHUB_ACTIONS:-}" ]] && echo "::notice::Pending migrations: ${pending:-none}"

if [[ "$MODE" != "deploy" ]]; then exit 0; fi

if $needs_baseline; then
  "${SB[@]}" migration repair --status applied "${BASELINE[@]}" "${TARGET[@]}" --yes
fi
if [[ -n "$pending" ]]; then
  "${SB[@]}" db push "${TARGET[@]}" --yes
else
  echo "Nothing to apply."
fi
