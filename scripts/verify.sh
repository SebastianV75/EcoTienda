#!/usr/bin/env bash
# Verification helper. How to use it: .claude/skills/verify-ecotienda/SKILL.md
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
SCRATCH="${HOME}/.cache/agent-scratch"
LOCK="${SCRATCH}/heavy-build.lock"
LOCK_WAIT=1800

DB_IMAGE=docker.io/library/postgres:16-alpine # the same as .github/workflows/ci.yml
AUTH_IMAGE=docker.io/supabase/gotrue:v2.200.0
REST_IMAGE=docker.io/postgrest/postgrest:v14.18
STORAGE_IMAGE=docker.io/supabase/storage-api:v1.112.8

fail() {
  printf 'error: %s\n' "$1" >&2
  [[ -z "${2:-}" ]] || printf '  next: %s\n' "$2" >&2
  exit 1
}

usage() {
  cat <<'USAGE'
verify.sh - check that a change in EcoTienda works, with the real app and a local Supabase

Usage: scripts/verify.sh <command>

  doctor             Check tools, dependencies and what is running
  check              Lint, types and production build
  test [file...]     Automated tests (all, or the given files) with a temporary PostgreSQL
  up                 Build and start the app with a local Supabase and invented people
  walk [spec...]     Walk the main flow as technician (phone) and office, and save captures
  down               Stop everything `up` started; captures and logs stay
  clean [--dry-run]  Delete the evidence folder of this task

ECOTIENDA_VERIFY_TASK names the task (default: the branch).
Evidence: ~/.cache/agent-scratch/ecotienda-verify-<task>/ (captures, logs, failures)
It never uses a remote Supabase and refuses to build or start next to a real .env file.
USAGE
}

# One app per worktree, because they share .next: the state lives in the git folder of the worktree.
RUN="$(git rev-parse --absolute-git-dir)/ecotienda-verify"
STATE="${RUN}/state"
TASK="${ECOTIENDA_VERIFY_TASK:-$(git branch --show-current)}"
TASK="$(printf '%s' "${TASK:-$(basename "$ROOT")}" | tr '[:upper:]' '[:lower:]' | tr -cs 'a-z0-9\n' '-' | sed 's/^-*//; s/-*$//')"
[[ -n "$TASK" ]] || fail "the task name is empty" "set ECOTIENDA_VERIFY_TASK=<short-name>"
# The app that is up keeps the task that started it, even if the branch changes.
# shellcheck disable=SC1090
if [[ -f "$STATE" ]]; then source "$STATE"; fi
DIR="${SCRATCH}/ecotienda-verify-${TASK}"

# --- helpers -------------------------------------------------------------------------------------

# One heavy job at a time on the machine. The job runs in its own process group: if this script is
# interrupted, the whole group stops before the lock is released.
heavy() {
  local fd=""
  # Called as `flock <lock> scripts/verify.sh ...`: reuse that lock, or we would wait for ourselves.
  # The app that stays up must not keep it, so our copy is closed: call `heavy` once per command.
  for fd in /proc/$$/fd/*; do
    [[ "$(readlink "$fd")" != "$LOCK" ]] || break
    fd=""
  done
  if [[ -n "$fd" ]]; then
    fd="${fd##*/}"
    if [[ "$fd" != 9 ]]; then exec 9>&"$fd" {fd}>&-; fi
  else
    exec 9>>"$LOCK"
  fi
  if ! flock -n 9; then
    echo "waiting: another heavy job holds ${LOCK}"
    flock -w "$LOCK_WAIT" 9 || fail "the lock is still taken after ${LOCK_WAIT}s" "see who has it: fuser -v ${LOCK}"
  fi
  local code=0
  set -m
  "$@" 9>&- </dev/null &
  JOB=$!
  set +m
  trap 'stop_job; exit 130' INT
  trap 'stop_job; exit 143' TERM HUP
  wait "$JOB" || code=$?
  trap - INT TERM HUP
  exec 9>&-
  return "$code"
}

stop_job() {
  local signal
  for signal in INT TERM KILL; do
    kill -s "$signal" -- "-${JOB}" 2>/dev/null || return 0
    for _ in {1..80}; do kill -0 -- "-${JOB}" 2>/dev/null || return 0; sleep 0.1; done
  done
}

# logged <name> <command...>: one line if it works; the end of the log if it does not.
logged() {
  local name="$1" start=$SECONDS
  shift
  mkdir -p "${DIR}/logs"
  local log="${DIR}/logs/${name}.log"
  if "$@" >"$log" 2>&1; then
    echo "ok: ${name} ($((SECONDS - start))s)"
  else
    tail -n 40 "$log" >&2
    printf 'failed: %s (%ss)\n  log: %s\n' "$name" "$((SECONDS - start))" "$log" >&2
    return 1
  fi
}

# wait_for <seconds> <command...>
wait_for() {
  local tries=$(($1 * 4))
  shift
  while ((tries-- > 0)); do
    "$@" >/dev/null 2>&1 && return 0
    sleep 0.25
  done
  return 1
}

need_dependencies() {
  [[ -x node_modules/.bin/next ]] || fail "dependencies are not installed" "pnpm install --frozen-lockfile"
}

container_engine() {
  if docker info >/dev/null 2>&1; then echo docker
  elif podman info >/dev/null 2>&1; then echo podman
  else return 1; fi
}

chromium_installed() {
  node -e 'process.exit(require("fs").existsSync(require("@playwright/test").chromium.executablePath()) ? 0 : 1)' 2>/dev/null
}

# Both addresses of localhost: a server on ::1 could answer instead of ours.
port_free() { ! (exec 3<>"/dev/tcp/127.0.0.1/$1") 2>/dev/null && ! (exec 3<>"/dev/tcp/::1/$1") 2>/dev/null; }

# Without waiting for a clean stop, which can take longer than an interruption allows.
remove_container() { # <engine> <name>
  "$1" kill "$2" >/dev/null 2>&1 || true
  "$1" rm -f -v "$2" >/dev/null 2>&1 || true
  local left # if the engine does not answer, we do not know that it is gone
  left="$("$1" ps -aq --filter "name=^$2\$" 2>/dev/null)" && [[ -z "$left" ]]
}

# Next.js reads these files by itself, and here they would point the app to the real Supabase.
refuse_real_env() {
  local file
  for file in .env .env.local .env.production .env.production.local; do
    [[ ! -e "$file" ]] || fail "${file} exists: the app could connect to the real Supabase" \
      "use a clean worktree: git worktree add <folder> <branch>"
  done
}

# The app sees only these variables: nothing from the shell of whoever runs this.
app_env() {
  env -i PATH="$PATH" HOME="$HOME" LANG="${LANG:-C.UTF-8}" NEXT_TELEMETRY_DISABLED=1 \
    ECOTIENDA_VERIFY_OWNER="$RUN" \
    APP_URL="http://localhost:${PORT}" \
    NEXT_PUBLIC_SUPABASE_URL="http://localhost:${API_PORT}" \
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY="$ANON_KEY" \
    SUPABASE_SERVICE_ROLE_KEY="$SERVICE_KEY" \
    NEXT_PUBLIC_GOOGLE_MAPS_API_KEY="" GOOGLE_MAPS_API_KEY="" \
    "$@"
}

# What ends up in the app or its database. If it changes, what runs is not what is in the folder.
fingerprint() {
  git ls-files -z -co --exclude-standard -- src public supabase docs/sql docs/quotations-schema.sql middleware.ts \
    next.config.ts postcss.config.mjs tsconfig.json package.json pnpm-lock.yaml scripts/verify ':!scripts/verify/*.ts' |
    LC_ALL=C sort -z | { xargs -0 sha1sum 2>/dev/null || true; } | sha1sum | cut -d' ' -f1 # a deleted file is not an error
}

is_up() { [[ -f "$STATE" ]]; }
app_answers() { [[ -n "$PORT" ]] && curl -fsS -m 10 -o /dev/null "http://localhost:${PORT}/auth/sign-in" && api_ready /auth/v1/health && api_ready /rest/v1/; }
current() { [[ "$(fingerprint)" == "$FINGERPRINT" && "$(cat .next/BUILD_ID 2>/dev/null)" == "$BUILD" ]]; }

need_app() {
  is_up || fail "the app is not up" "scripts/verify.sh up"
  app_answers 2>/dev/null || fail "the app or its Supabase does not answer on port ${PORT}" "scripts/verify.sh down && scripts/verify.sh up (log: ${DIR}/logs/app.log)"
  current || fail "the code or .next changed after \`up\`: this would not check your code" "scripts/verify.sh up"
}

# The app carries our variable, and so do its children: nothing else is touched.
owned() { grep -lzxF "ECOTIENDA_VERIFY_OWNER=${RUN}" /proc/[0-9]*/environ 2>/dev/null | cut -d/ -f3 || true; }

stop_owned() {
  local signal pids
  for signal in TERM KILL; do
    for _ in {1..50}; do
      pids="$(owned)"
      [[ -n "$pids" ]] || return 0
      # shellcheck disable=SC2086
      kill -s "$signal" $pids 2>/dev/null || true
      sleep 0.1
    done
  done
}

# --- local Supabase --------------------------------------------------------------------------------

psql_in() { "$ENGINE" exec -i "${NAME}-db" psql -X -q -v ON_ERROR_STOP=1 -U postgres -d postgres "$@"; }

# Every service shares the network of the database container, so only the gateway has a port,
# and only on this machine.
service() { # <suffix> <options and image...>
  local suffix="$1"
  shift
  "$ENGINE" run -d --name "${NAME}-${suffix}" --network "container:${NAME}-db" "$@"
}

api_ready() { curl -fsS -m 3 -o /dev/null -H "apikey: ${ANON_KEY}" -H "authorization: Bearer ${ANON_KEY}" "http://localhost:${API_PORT}$1"; }

# It runs inside `||`, where bash ignores `set -e`: every step says what to do if it fails.
start_supabase() {
  local db=127.0.0.1:5432/postgres
  "$ENGINE" run -d --name "${NAME}-db" -p "127.0.0.1:${API_PORT}:8000" -e POSTGRES_PASSWORD=local-only \
    "$DB_IMAGE" -c fsync=off -c shared_buffers=64MB || return 1
  # By TCP: while the image prepares the database it only listens on its socket.
  wait_for 40 "$ENGINE" exec "${NAME}-db" pg_isready -q -h 127.0.0.1 -U postgres || return 1
  psql_in <scripts/verify/roles.sql || return 1

  service gateway -v "${ROOT}/scripts/verify/gateway.mjs:/gateway.mjs:ro,z" --entrypoint node "$STORAGE_IMAGE" /gateway.mjs || return 1
  # No mail server: Auth confirms the accounts and sends nothing.
  service auth -e GOTRUE_API_HOST=0.0.0.0 -e GOTRUE_API_PORT=9999 -e API_EXTERNAL_URL="http://localhost:${API_PORT}/auth/v1" \
    -e GOTRUE_DB_DRIVER=postgres -e GOTRUE_DB_DATABASE_URL="postgres://supabase_auth_admin:local-only@${db}" \
    -e GOTRUE_SITE_URL="http://localhost:${PORT}" -e GOTRUE_DISABLE_SIGNUP=true -e GOTRUE_MAILER_AUTOCONFIRM=true \
    -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true -e GOTRUE_JWT_SECRET="$JWT_SECRET" -e GOTRUE_JWT_EXP=3600 \
    -e GOTRUE_JWT_AUD=authenticated -e GOTRUE_JWT_DEFAULT_GROUP_NAME=authenticated -e GOTRUE_JWT_ADMIN_ROLES=service_role \
    "$AUTH_IMAGE" || return 1
  service storage -e ANON_KEY="$ANON_KEY" -e SERVICE_KEY="$SERVICE_KEY" -e AUTH_JWT_SECRET="$JWT_SECRET" \
    -e DATABASE_URL="postgres://supabase_storage_admin:local-only@${db}" -e DB_INSTALL_ROLES=false \
    -e STORAGE_BACKEND=file -e FILE_STORAGE_BACKEND_PATH=/tmp/storage -e GLOBAL_S3_BUCKET=local -e TENANT_ID=local \
    -e REGION=local -e FILE_SIZE_LIMIT=52428800 -e ENABLE_IMAGE_TRANSFORMATION=false "$STORAGE_IMAGE" || return 1
  wait_for 40 api_ready /auth/v1/health || return 1
  wait_for 40 api_ready /storage/v1/status || return 1

  # The schema of the app goes after theirs: it refers to auth.users and storage.objects.
  node scripts/verify/schema.mjs | psql_in || return 1
  service rest -e PGRST_DB_URI="postgres://authenticator:local-only@${db}" -e PGRST_DB_SCHEMAS=public \
    -e PGRST_DB_EXTRA_SEARCH_PATH=public,extensions -e PGRST_DB_ANON_ROLE=anon -e PGRST_DB_MAX_ROWS=1000 \
    -e PGRST_JWT_SECRET="$JWT_SECRET" "$REST_IMAGE" || return 1
  wait_for 40 api_ready /rest/v1/
}

# --- commands --------------------------------------------------------------------------------------

cmd_doctor() {
  local bad=0 code engine bin
  report() { # <ok?> <what> <how to fix it>
    if [[ "$1" -eq 0 ]]; then echo "ok: $2"; else printf 'missing: %s\n  next: %s\n' "$2" "$3" >&2; bad=1; fi
  }
  # Keep in sync with "engines.node" in package.json.
  code=0
  node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 19) ? 0 : 1)' 2>/dev/null || code=1
  report $code "node 22.19+ ($(node --version 2>/dev/null || echo none))" "install Node 22.19 or newer"
  for bin in pnpm psql curl flock setsid; do
    code=0; command -v "$bin" >/dev/null || code=1
    report $code "$bin" "install ${bin}"
  done
  code=0; [[ -x node_modules/.bin/next ]] || code=1
  report $code "dependencies" "pnpm install --frozen-lockfile"
  code=0; chromium_installed || code=1
  report $code "Playwright's Chromium" "pnpm exec playwright install chromium"
  code=0; engine="$(container_engine)" || code=1
  report $code "container engine (${engine:-none})" "start Docker or install Podman (rootless, no daemon needed)"
  code=0; (refuse_real_env) 2>/dev/null || code=1
  report $code "no real .env file" "use a clean worktree: git worktree add <folder> <branch>"

  if ! is_up; then echo "app: down"
  elif ! app_answers 2>/dev/null; then echo "app: started but not answering on ${PORT} (scripts/verify.sh down)"
  elif ! current; then echo "app: up with an old build (scripts/verify.sh up)"
  else echo "app: up at http://localhost:${PORT}"; fi
  [[ "$bad" -eq 0 ]] || { echo "status: failed" >&2; exit 1; }
  echo "status: ok"
}

run_check() {
  local code=0
  logged lint pnpm lint || code=1
  logged typecheck pnpm typecheck || code=1
  logged build pnpm build || code=1
  return "$code"
}

cmd_check() {
  need_dependencies
  refuse_real_env
  ! is_up || fail "the app is up and \`check\` would replace its build" "scripts/verify.sh down"
  heavy run_check
  echo "status: ok"
}

run_tests() {
  local engine name="ecotienda-test-$$" port code=0
  if [[ -z "${TEST_DATABASE_URL:-}" ]]; then
    engine="$(container_engine)" || fail "the database tests need PostgreSQL" "start Docker, install Podman or set TEST_DATABASE_URL"
    # shellcheck disable=SC2064
    trap "remove_container $engine $name" EXIT
    "$engine" run -d --name "$name" -p 127.0.0.1::5432 -e POSTGRES_PASSWORD=local-only "$DB_IMAGE" -c fsync=off >/dev/null
    port="$("$engine" port "$name" 5432/tcp | head -n1)"
    wait_for 40 "$engine" exec "$name" pg_isready -q -h 127.0.0.1 -U postgres || fail "PostgreSQL did not start" "$engine logs $name"
    export TEST_DATABASE_URL="postgresql://postgres:local-only@127.0.0.1:${port##*:}/postgres"
  fi
  local files=("$@")
  [[ $# -gt 0 ]] || files=("tests/**/*.test.mjs")
  logged test node --import ./tests/register-path-aliases.mjs --test "${files[@]}" || code=$?
  grep -E '^(ℹ|#) (tests|pass|fail) ' "${DIR}/logs/test.log" || true
  return "$code"
}

cmd_test() {
  need_dependencies
  heavy run_tests "$@"
  echo "status: ok"
}

print_app() {
  cat <<INFO
app: http://localhost:${PORT}
people: admin@ejemplo.mx, oficina@ejemplo.mx, tecnico@ejemplo.mx, tecnico2@ejemplo.mx (password: solo-local-123)
sql: ${ENGINE} exec -it ${NAME}-db psql -U postgres
evidence: ${DIR}
INFO
}

cmd_up() {
  need_dependencies
  refuse_real_env
  if is_up; then
    if app_answers 2>/dev/null && current; then echo "status: already up"; print_app; return; fi
    cmd_down
  fi
  ENGINE="$(container_engine)" || fail "there is no container engine for the local Supabase" "start Docker or install Podman"
  chromium_installed || fail "Playwright's Chromium is missing" "pnpm exec playwright install chromium"

  # The name comes from the folder, so nobody else can have it. The port is chosen inside the lock.
  NAME="ecotienda-verify-$(sha1sum <<<"$ROOT" | cut -c1-10)" PORT="" API_PORT=""
  FINGERPRINT="$(fingerprint)" BUILD=""
  eval "$(node scripts/verify/keys.mjs)"
  mkdir -p "$RUN" "${DIR}/logs"
  save_state
  # Anything that fails from here on leaves nothing running.
  trap 'trap "" PIPE; load_state; cmd_down >/dev/null 2>&1' EXIT
  heavy start_everything || exit 1
  load_state
  BUILD="$(cat .next/BUILD_ID)"
  save_state
  trap - EXIT
  echo "status: up"
  print_app
}

save_state() {
  # Without "declare", which would make them local to the function that reads the file.
  (umask 077; declare -p TASK PORT API_PORT ENGINE NAME FINGERPRINT BUILD JWT_SECRET ANON_KEY SERVICE_KEY | sed 's/^declare -[^ ]* //' >"$STATE")
}

# The heavy job runs in another process: the port that it chose comes back through the file.
load_state() {
  # shellcheck disable=SC1090
  if [[ -f "$STATE" ]]; then source "$STATE"; fi
}

choose_port() {
  local seed try
  seed=$(cksum <<<"$ROOT" | cut -d' ' -f1)
  for try in {0..199}; do
    PORT=$((24000 + (seed + try) % 200)) API_PORT=$((PORT + 1000))
    if port_free "$PORT" && port_free "$API_PORT"; then return 0; fi
  done
  echo "failed: no free ports between 24000 and 24199. Run scripts/verify.sh down in the worktrees that left their app up" >&2
  return 1
}

start_everything() {
  choose_port || return 1
  save_state || return 1
  # The address of Supabase is baked into the browser code, so every `up` builds.
  logged build app_env pnpm build || return 1
  logged supabase start_supabase || return 1
  logged seed app_env node scripts/verify/seed.mjs || return 1
  app_env setsid node_modules/.bin/next start -H 127.0.0.1 -p "$PORT" >"${DIR}/logs/app.log" 2>&1 </dev/null &
  wait_for 30 app_answers || { tail -n 20 "${DIR}/logs/app.log" >&2; echo "failed: the app did not start" >&2; return 1; }
}

walkthrough() {
  need_app # again: the wait for the lock can be long
  ECOTIENDA_VERIFY_DIR="$DIR" ECOTIENDA_VERIFY_PORT="$PORT" ECOTIENDA_VERIFY_API_PORT="$API_PORT" \
    pnpm exec playwright test --config scripts/verify/playwright.config.ts "$@"
}

cmd_walk() {
  need_app
  local specs=("$@") code=0
  if [[ $# -eq 0 ]]; then
    specs=(walk.spec.ts)
    rm -rf "${DIR}/captures" # captures of an earlier run must not pass for new ones
  fi
  mkdir -p "${DIR}/captures"
  heavy walkthrough "${specs[@]}" || code=$?
  echo "captures: ${DIR}/captures ($(find "${DIR}/captures" -name '*.png' | wc -l))"
  [[ $code -eq 0 ]] || fail "the walkthrough failed" "look at ${DIR}/failures and ${DIR}/logs/app.log"
  echo "status: ok (now open the captures and look at them)"
}

cmd_down() {
  is_up || { echo "status: already down"; return; }
  stop_owned
  local suffix
  for suffix in rest storage auth gateway db; do
    remove_container "$ENGINE" "${NAME}-${suffix}" ||
      fail "the container ${NAME}-${suffix} is still there" "${ENGINE} rm -f ${NAME}-${suffix}"
  done
  [[ -z "$PORT" ]] || port_free "$PORT" || fail "port ${PORT} is still in use" "see who has it: ss -ltnp 'sport = :${PORT}'"
  rm -rf "$RUN"
  # The build points to a Supabase that no longer exists.
  rm -f .next/BUILD_ID
  echo "status: down (evidence stays in ${DIR})"
}

cmd_clean() {
  case "${1:-}" in
    "") ;;
    --dry-run) if [[ -d "$DIR" ]]; then echo "would-remove: ${DIR}"; else echo "status: nothing to remove"; fi; return ;;
    *) fail "unknown option '$1' for clean" "scripts/verify.sh clean [--dry-run]" ;;
  esac
  ! is_up || fail "the app is still up" "scripts/verify.sh down"
  [[ -d "$DIR" ]] || { echo "status: nothing to remove"; return; }
  rm -rf "$DIR"
  echo "removed: ${DIR}"
}

cmd="${1:-help}"
shift || true
case "$cmd" in
  doctor | check | up | down) [[ $# -eq 0 ]] || fail "'$cmd' takes no arguments" "scripts/verify.sh help" ;;
esac
case "$cmd" in
  -h | --help | help) usage ;;
  doctor | check | test | up | walk | down | clean) mkdir -p "$SCRATCH"; "cmd_$cmd" "$@" ;;
  *) fail "unknown command '$cmd'" "scripts/verify.sh help" ;;
esac
