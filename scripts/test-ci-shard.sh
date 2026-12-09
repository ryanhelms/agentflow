#!/usr/bin/env bash
# Checks that scripts/ci-shard.sh puts every package, every test of a package that
# scripts/ci-split.txt divides, and every internal/webui test in exactly one shard, so
# splitting CI never drops a test.
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
module="$(go list -m)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
tab="$(printf '\t')"

fail() { echo "FAIL: $*" >&2; exit 1; }

# The shard counts are the workflow's own, so the two cannot drift apart.
pkg_shards="$(sed -nE 's/.*scripts\/ci-shard\.sh run "[$]SHARD" ([0-9]+).*/\1/p' .github/workflows/ci.yml | head -1)"
webui_shards="$(sed -nE 's/.*scripts\/ci-shard\.sh webui "[$]SHARD" ([0-9]+).*/\1/p' .github/workflows/ci.yml | head -1)"
[ -n "$pkg_shards" ] && [ -n "$webui_shards" ] || fail "the shard counts are not in .github/workflows/ci.yml"
matrix_pkgs="$(sed -nE 's/.*go-packages \(.*\/([0-9]+)\).*/\1/p' .github/workflows/ci.yml | head -1)"
matrix_webui="$(sed -nE 's/.*go-console \(.*\/([0-9]+)\).*/\1/p' .github/workflows/ci.yml | head -1)"
[ "$matrix_pkgs" = "$pkg_shards" ] && [ "$matrix_webui" = "$webui_shards" ] || fail "a job's name says $matrix_pkgs and $matrix_webui shards, its command $pkg_shards and $webui_shards"

# Every shard's items: "./pkg" for a whole package, "./pkg<TAB>regex" for a part of a split one.
: >"$tmp/items"
i=1
while [ "$i" -le "$pkg_shards" ]; do
  scripts/ci-shard.sh pkgs "$i" "$pkg_shards" >>"$tmp/items"
  i=$((i + 1))
done

# Every package outside internal/webui is in exactly one shard, whole or divided.
go list ./... | grep -vx "$module/internal/webui" | sed "s#^$module/#./#" | sort >"$tmp/want-pkgs"
cut -d "$tab" -f 1 "$tmp/items" | sort -u >"$tmp/got-pkgs"
diff "$tmp/want-pkgs" "$tmp/got-pkgs" >/dev/null || fail "the package shards are not every package"
grep -v "$tab" "$tmp/items" | sort >"$tmp/whole"
cut -d "$tab" -f 1 "$tmp/items" | grep -vxF -f "$tmp/whole" | sort -u >"$tmp/split-pkgs" || true
if [ -n "$(sort "$tmp/whole" | uniq -d)" ]; then fail "a package is in two shards"; fi
if [ -n "$(sort -u "$tmp/whole" | grep -xF -f "$tmp/split-pkgs" || true)" ]; then fail "a split package also runs whole"; fi
grep -v '^#' scripts/ci-split.txt | awk 'NF == 2 { print "./" $1 }' | sort >"$tmp/want-split"
diff "$tmp/want-split" "$tmp/split-pkgs" >/dev/null || fail "scripts/ci-split.txt and the split packages differ"

# Every test the compiler lists for a split package is in the regex of exactly one part.
n_split_tests=0
while read -r pkg; do
  [ -n "$pkg" ] || continue
  go test -list '.*' "$pkg" | grep -E '^(Test|Fuzz|Example)' | sort >"$tmp/want-tests"
  grep "^$pkg$tab" "$tmp/items" | cut -d "$tab" -f 2 | sed -E 's/^\^\(//; s/\)\$$//' | tr '|' '\n' | sort >"$tmp/got-tests"
  if [ -n "$(uniq -d "$tmp/got-tests")" ]; then fail "$pkg: a test is in two parts: $(uniq -d "$tmp/got-tests" | head -3 | tr '\n' ' ')"; fi
  missing="$(comm -23 "$tmp/want-tests" "$tmp/got-tests" | head -5 | tr '\n' ' ')"
  [ -z "$missing" ] || fail "$pkg: tests in no part: $missing"
  n_split_tests=$((n_split_tests + $(wc -l <"$tmp/want-tests")))
done <"$tmp/split-pkgs"

# Every webui test the compiler lists must be in a regex of exactly one shard.
go test -list '.*' ./internal/webui | grep '^Test' | sort >"$tmp/want-tests"
: >"$tmp/got-tests"
i=1
while [ "$i" -le "$webui_shards" ]; do
  scripts/ci-shard.sh webui "$i" "$webui_shards" | sed -E 's/^\^\(//; s/\)\$$//' | tr '|' '\n' >>"$tmp/got-tests"
  i=$((i + 1))
done
sort "$tmp/got-tests" >"$tmp/got-tests.sorted"
diff "$tmp/want-tests" "$tmp/got-tests.sorted" >/dev/null || fail "the webui shards are not every test exactly once"

echo "ok: $(wc -l <"$tmp/want-pkgs" | tr -d ' ') packages ($(wc -l <"$tmp/split-pkgs" | tr -d ' ') split, $n_split_tests tests in exactly one part) and $(wc -l <"$tmp/want-tests" | tr -d ' ') webui tests, each in one shard"
