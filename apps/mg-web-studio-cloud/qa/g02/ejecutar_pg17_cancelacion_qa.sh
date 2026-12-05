#!/usr/bin/env bash
# G02: PostgreSQL 17 desechable solo en GitHub Actions/QA.
set -Eeuo pipefail
umask 077
expected='qa/mg-g02-pg17-cancel-20261205'
repo='glovermarkou05-commits/glovermarkou05-commits.github.io'
ref="refs/heads/$expected"
container='mg-g02-pg17-cancel-only'
image='postgres:17.11-bookworm'
userdb='mg_g02_ephemeral'
dbname='mg_g02_cancel_qa'
fail() { echo "G02_PG17_FAIL: $1" >&2; exit 1; }
blocked() { echo "G02_PG17_BLOCKED: $1" >&2; exit 2; }
[[ "${GITHUB_ACTIONS:-}" == true && "${RUNNER_ENVIRONMENT:-}" == github-hosted && "${RUNNER_OS:-}" == Linux ]] || blocked runner
[[ "${GITHUB_REPOSITORY:-}" == "$repo" && "${GITHUB_REF:-}" == "$ref" ]] || blocked repo_or_branch
[[ "${G02_PG17_SCOPE:-}" == MG_G02_PG17_CANCEL_DISPOSABLE_ONLY && "${G02_PG17_OWNER_CONSENT:-}" == AUTORIZO_PG17_DESECHABLE_G02_SIN_DATOS_REALES ]] || blocked consent
[[ -n "${RUNNER_TEMP:-}" && -d "$RUNNER_TEMP" && "$(id -u)" != 0 ]] || blocked unsafe_runner
command -v docker >/dev/null && command -v openssl >/dev/null && command -v timeout >/dev/null || blocked tools
if docker container inspect "$container" >/dev/null 2>&1; then blocked container_exists; fi
created=0
workdir="$(mktemp -d "$RUNNER_TEMP/mg-g02-pg17-XXXXXXXX")"
[[ -d "$workdir" ]] || fail tempdir
workers=()
cleanup() {
  rc=$?
  trap - EXIT INT TERM
  for pid in "${workers[@]}"; do kill "$pid" 2>/dev/null || true; wait "$pid" 2>/dev/null || true; done
  if [[ "$created" == 1 ]]; then docker stop -t 5 "$container" >/dev/null 2>&1 || true; docker rm -f -v "$container" >/dev/null 2>&1 || true; fi
  if docker container inspect "$container" >/dev/null 2>&1; then echo G02_PG17_CLEANUP_FAIL >&2; exit 1; fi
  rm -f -- "$workdir"/timeout.log "$workdir"/cancel.log "$workdir"/rollback.log
  rmdir -- "$workdir" 2>/dev/null || true
  [[ ! -d "$workdir" ]] || { echo G02_PG17_CLEANUP_FAIL >&2; exit 1; }
  echo G02_PG17_CLEANUP_VERIFIED
  exit "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# La descarga accede al registro desde el runner; el contenedor se mantiene sin red.
timeout 120s docker pull --quiet "$image" >/dev/null || fail image_pull
image_id="$(docker image inspect "$image" --format '{{.Id}}')"
[[ "$image_id" =~ ^sha256:[0-9a-f]{64}$ ]] || fail image_id
printf 'G02_PG17_IMAGE: %s\n' "$image_id"
password="$(openssl rand -hex 32)"
[[ "$password" =~ ^[0-9a-f]{64}$ ]] || fail password
created=1
docker run --detach --rm --pull never --name "$container" --network none \
  --memory 1024m --memory-swap 1024m --cpus 1 --pids-limit 128 \
  --security-opt no-new-privileges --read-only \
  --tmpfs /var/lib/postgresql/data:rw,size=671088640 \
  --tmpfs /var/run/postgresql:rw,size=33554432 \
  --tmpfs /tmp:rw,size=33554432 \
  -e "POSTGRES_PASSWORD=$password" -e "POSTGRES_USER=$userdb" -e "POSTGRES_DB=$dbname" \
  "$image" postgres -c listen_addresses= >/dev/null
unset password
[[ "$(docker inspect "$container" --format '{{.HostConfig.NetworkMode}}')" == none ]] || fail network
ports="$(docker inspect "$container" --format '{{json .HostConfig.PortBindings}}')"
[[ "$ports" == null || "$ports" == '{}' ]] || fail published_ports
[[ "$(docker inspect "$container" --format '{{json .Config.Cmd}}')" == '["postgres","-c","listen_addresses="]' ]] || fail listener
ready=0
for n in $(seq 1 80); do
  if docker exec "$container" pg_isready -q -h /var/run/postgresql -U "$userdb" -d "$dbname"; then ready=1; break; fi
  sleep 0.25
done
[[ "$ready" == 1 ]] || fail readiness
[[ "$(docker exec "$container" postgres --version)" == 'postgres (PostgreSQL) 17.'* ]] || fail version
echo G02_PG17_CHECK_PASS: ISOLATED_PG17_READY
sql() { timeout 12s docker exec "$container" psql -X -A -t -q -v ON_ERROR_STOP=1 -h /var/run/postgresql -U "$userdb" -d "$dbname" "$@"; }
worker() {
  timeout 15s docker exec -e "PGAPPNAME=$1" "$container" psql -X -A -t -q -v ON_ERROR_STOP=1 -v VERBOSITY=verbose -h /var/run/postgresql -U "$userdb" -d "$dbname" -c "$2" >"$3" 2>&1
}
sleeping_count() { sql -c "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND application_name='$1' AND state='active' AND wait_event_type='Timeout' AND wait_event='PgSleep' AND pid<>pg_backend_pid();"; }
await_sleep() {
  for n in $(seq 1 60); do if [[ "$(sleeping_count "$1")" == 1 ]]; then return; fi; sleep 0.1; done
  fail pgsleep_not_observed
}
cancel_sleep() {
  result="$(sql -c "SELECT COALESCE(bool_and(pg_cancel_backend(pid)),false) FROM pg_stat_activity WHERE datname=current_database() AND application_name='$1' AND state='active' AND wait_event_type='Timeout' AND wait_event='PgSleep' AND pid<>pg_backend_pid();")"
  [[ "$result" == t ]] || fail cancel_signal_not_accepted
}
await_no_active() {
  for n in $(seq 1 40); do
    c="$(sql -c "SELECT count(*) FROM pg_stat_activity WHERE datname=current_database() AND application_name='$1' AND state='active' AND pid<>pg_backend_pid();")"
    if [[ "$c" == 0 ]]; then return; fi
    sleep 0.1
  done
  fail query_still_active
}
# 1. Deadline real del motor (SQLSTATE 57014).
if sql -v VERBOSITY=verbose -c "BEGIN; SET LOCAL statement_timeout = '250ms'; SELECT pg_sleep(4); COMMIT;" >"$workdir/timeout.log" 2>&1; then fail timeout_not_enforced; fi
grep -q 57014 "$workdir/timeout.log" || fail timeout_sqlstate
echo G02_PG17_CHECK_PASS: SQL_TIMEOUT_57014
# 2. Cancelación específica de una consulta efectivamente dentro de pg_sleep.
worker g02_cancel_target 'SELECT pg_sleep(9);' "$workdir/cancel.log" & pid=$!; workers+=("$pid")
await_sleep g02_cancel_target
cancel_sleep g02_cancel_target
if wait "$pid"; then fail cancel_worker_succeeded; fi
await_no_active g02_cancel_target
grep -q 57014 "$workdir/cancel.log" || fail cancel_sqlstate
echo G02_PG17_CHECK_PASS: QUERY_CANCEL_57014
# 3. Transacción no confirmada: inserción previa, pg_sleep, interrupción y rollback.
sql -c 'CREATE TABLE g02_fixture(id integer primary key);' >/dev/null
worker g02_rollback_target 'BEGIN; INSERT INTO g02_fixture(id) VALUES(1); SELECT pg_sleep(9); COMMIT;' "$workdir/rollback.log" & pid=$!; workers+=("$pid")
await_sleep g02_rollback_target
cancel_sleep g02_rollback_target
if wait "$pid"; then fail rollback_worker_succeeded; fi
await_no_active g02_rollback_target
grep -q 57014 "$workdir/rollback.log" || fail rollback_sqlstate
[[ "$(sql -c 'SELECT count(*) FROM g02_fixture;')" == 0 ]] || fail uncommitted_row_remains
echo G02_PG17_CHECK_PASS: ROLLBACK_ZERO_ROWS
# Un solo muestreo; no certifica memoria acotada bajo carga extensa.
[[ -n "$(docker stats "$container" --no-stream --format '{{.MemUsage}}' 2>/dev/null || true)" ]] || fail memory_sample
echo G02_PG17_CHECK_PASS: MEMORY_SAMPLE_ONLY
echo 'G02_PG17_RESULT: DISPOSABLE_SQL_LAB_PASS; FULL_BACKEND_TEST=NOT_EXECUTED; V67=0/32; PRODUCTION=NO_GO'