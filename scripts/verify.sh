#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
SCRATCH_ROOT="${HOME}/.cache/agent-scratch"

usage() {
  cat <<'EOF'
verify.sh - Deterministic verification helper for EcoTienda

Usage:
  scripts/verify.sh <command> [options]

Commands:
  doctor              Check required tools and repo files
  check               Run lint and production build
  test                Run unit/integration test suite
  clean [--dry-run]   Remove ecotienda-verify-* scratch folders
                      (from every session; check with --dry-run first)

Run "pnpm install" first. Database tests are skipped unless TEST_DATABASE_URL
points to a local PostgreSQL (see README).

Examples:
  scripts/verify.sh doctor
  scripts/verify.sh check
  scripts/verify.sh test
  scripts/verify.sh clean --dry-run
EOF
}

cmd_doctor() {
  local ok=1
  for bin in node pnpm; do
    if command -v "$bin" >/dev/null 2>&1; then
      printf "ok: %s (%s)\n" "$bin" "$("$bin" --version 2>&1 | head -n1)"
    else
      printf "missing: %s\n" "$bin" >&2
      ok=0
    fi
  done
  for path in package.json pnpm-lock.yaml node_modules; do
    if [[ -e "${ROOT}/${path}" ]]; then
      printf "ok: %s\n" "$path"
    else
      printf "missing: %s\n" "$path" >&2
      ok=0
    fi
  done
  # Keep in sync with "engines.node" in package.json.
  if command -v node >/dev/null 2>&1 &&
    ! node -e 'const [a, b] = process.versions.node.split(".").map(Number); process.exit(a > 22 || (a === 22 && b >= 19) ? 0 : 1)'; then
    printf "unsupported: node >= 22.19.0 is required\n" >&2
    ok=0
  fi
  [[ "$ok" -eq 1 ]] || { printf "status: failed\n" >&2; exit 1; }
  printf "status: ok\n"
}

cmd_check() {
  local start
  start=$(date +%s)
  (cd "$ROOT" && pnpm lint && pnpm build)
  printf "status: ok\nduration: %ds\n" "$(( $(date +%s) - start ))"
}

cmd_test() {
  local start
  start=$(date +%s)
  (cd "$ROOT" && pnpm test)
  printf "status: ok\nduration: %ds\n" "$(( $(date +%s) - start ))"
}

cmd_clean() {
  local dry_run=0
  if [[ "$#" -gt 1 ]]; then
    printf "Error: clean takes at most one option.\n  scripts/verify.sh clean [--dry-run]\n" >&2
    exit 1
  fi
  if [[ "${1:-}" == "--dry-run" ]]; then
    dry_run=1
  elif [[ -n "${1:-}" ]]; then
    printf "Error: Unknown option '%s' for clean.\n  scripts/verify.sh clean [--dry-run]\n" "$1" >&2
    exit 1
  fi

  local found=0
  shopt -s nullglob
  for dir in "${SCRATCH_ROOT}"/ecotienda-verify-*; do
    found=1
    if [[ "$dry_run" -eq 1 ]]; then
      printf "would-remove: %s\n" "$dir"
    else
      rm -rf "$dir"
      printf "removed: %s\n" "$dir"
    fi
  done
  shopt -u nullglob
  if [[ "$found" -eq 0 ]]; then
    printf "status: clean (nothing to remove)\n"
  else
    printf "status: ok\ndry_run: %d\n" "$dry_run"
  fi
}

cmd="${1:-}"
shift || true

case "$cmd" in
  -h|--help|help|"")
    usage
    exit 0
    ;;
  doctor) cmd_doctor ;;
  check) cmd_check ;;
  test) cmd_test ;;
  clean) cmd_clean "$@" ;;
  *)
    printf "Error: Unknown command '%s'.\n  Run: scripts/verify.sh --help\n" "$cmd" >&2
    exit 1
    ;;
esac
