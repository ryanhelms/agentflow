#!/usr/bin/env bash
# Checks that scripts/ci-shard.sh puts every package and every internal/webui test in
# exactly one shard, so splitting CI never drops a test.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
module="$(go list -m)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

fail() { echo "FAIL: $*" >&2; exit 1; }

# The shard counts are the workflow's own, so the two cannot drift apart.
pkg_shards="$(sed -nE 's/.*scripts\/ci-shard\.sh pkgs "[$]SHARD" ([0-9]+).*/\1/p' .github/workflows/ci.yml | head -1)"
webui_shards="$(sed -nE 's/.*scripts\/ci-shard\.sh webui "[$]SHARD" ([0-9]+).*/\1/p' .github/workflows/ci.yml | head -1)"
[ -n "$pkg_shards" ] && [ -n "$webui_shards" ] || fail "the shard counts are not in .github/workflows/ci.yml"

: >"$tmp/got-pkgs"
i=1
while [ "$i" -le "$pkg_shards" ]; do
  scripts/ci-shard.sh pkgs "$i" "$pkg_shards" >>"$tmp/got-pkgs"
  i=$((i + 1))
done
go list ./... | grep -vx "$module/internal/webui" | sed "s#^$module/#./#" | sort >"$tmp/want-pkgs"
sort "$tmp/got-pkgs" >"$tmp/got-pkgs.sorted"
diff "$tmp/want-pkgs" "$tmp/got-pkgs.sorted" >/dev/null || fail "the package shards are not every package exactly once"

# Every test the compiler lists must be in a regex of exactly one shard.
go test -list '.*' ./internal/webui | grep '^Test' | sort >"$tmp/want-tests"
: >"$tmp/got-tests"
i=1
while [ "$i" -le "$webui_shards" ]; do
  scripts/ci-shard.sh webui "$i" "$webui_shards" | sed -E 's/^\^\(//; s/\)\$$//' | tr '|' '\n' >>"$tmp/got-tests"
  i=$((i + 1))
done
sort "$tmp/got-tests" >"$tmp/got-tests.sorted"
diff "$tmp/want-tests" "$tmp/got-tests.sorted" >/dev/null || fail "the webui shards are not every test exactly once"

echo "ok: $(wc -l <"$tmp/want-pkgs" | tr -d ' ') packages and $(wc -l <"$tmp/want-tests" | tr -d ' ') webui tests, each in one shard"
