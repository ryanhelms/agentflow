#!/usr/bin/env bash
# Splits CI's Go tests into shards that run in parallel jobs.
#
#   scripts/ci-shard.sh pkgs  INDEX TOTAL   the work of shard INDEX (1..TOTAL), one item per line
#   scripts/ci-shard.sh run   INDEX TOTAL   runs that work with `go test -race`
#   scripts/ci-shard.sh webui INDEX TOTAL   a -run regex for the internal/webui tests of that shard
#
# An item of pkgs is "./pkg" (all of its tests) or "./pkg<TAB>^(A|B)$" (only those tests,
# for a package that scripts/ci-split.txt divides). pkgs balances every package except
# internal/webui by the seconds in scripts/ci-weights.txt (heaviest first, each to the lightest
# shard); a split package is first dealt into parts by test name with the seconds in
# scripts/ci-test-weights.txt, and each part is balanced like a package. webui does the same
# with its tests and scripts/ci-webui-weights.txt. All of it is computed from the source, so a new
# package or test is in exactly one shard without editing anything; scripts/test-ci-shard.sh
# checks that with `go test -list`.
set -euo pipefail

kind="${1:-}" index="${2:-}" total="${3:-}"
case "$kind" in pkgs | run | webui) ;; *) echo "usage: $0 pkgs|run|webui INDEX TOTAL" >&2; exit 2 ;; esac
case "$index$total" in '' | *[!0-9]*) echo "usage: $0 pkgs|run|webui INDEX TOTAL" >&2; exit 2 ;; esac
if [ "$index" -lt 1 ] || [ "$index" -gt "$total" ]; then
  echo "shard $index is outside 1..$total" >&2
  exit 2
fi

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
module="$(go list -m)"

# The test functions of a package by source, one "PACKAGE TEST" line each. Files for another
# platform add names that `go test -run` simply does not find; scripts/test-ci-shard.sh checks
# against `go test -list` that none is missed.
split_tests() {
  local pkg
  grep -v '^#' scripts/ci-split.txt | while read -r pkg _; do
    [ -n "$pkg" ] || continue
    # shellcheck disable=SC2046 # the file list has no spaces
    grep -h -E '^func Test[A-Za-z0-9_]*\(' $(ls "$pkg"/*_test.go) |
      sed -E "s#^func (Test[A-Za-z0-9_]*)\\(.*#$pkg \\1#"
  done | sort -u
}

case "$kind" in
  pkgs)
    {
      go list ./... | grep -vx "$module/internal/webui" | sed "s#^$module/##" | sed 's/^/P /'
      split_tests | sed 's/^/T /'
    } |
      awk '
        FILENAME == ARGV[1] { if ($0 !~ /^#/ && NF == 2) w[$1] = $2; next }
        FILENAME == ARGV[2] { if ($0 !~ /^#/ && NF == 3) tw[$1 SUBSEP $2] = $3; next }
        FILENAME == ARGV[3] { if ($0 !~ /^#/ && NF == 2) parts[$1] = $2; next }
        $1 == "P" { if (!($2 in parts)) print ((($2 in w) ? w[$2] : 2) "\t" $2 "\t"); next }
        $1 == "T" { print ((($2 SUBSEP $3) in tw) ? tw[$2 SUBSEP $3] : 0.2) "\t" $2 "\t" $3 "\t" parts[$2] }
      ' scripts/ci-weights.txt scripts/ci-test-weights.txt scripts/ci-split.txt - |
      # tests of split packages: deal each, heaviest first, to the lightest of the package'"'"'s parts
      sort -t "$(printf '\t')" -k1,1nr -k2,2 -k3,3 |
      awk -F '\t' '
        $3 == "" { items[++n] = $1 "\t" $2 "\t"; next }
        {
          pkg = $2
          if (!(pkg in seen)) { seen[pkg] = 1; order[++np] = pkg }
          parts[pkg] = $4
          best = 1
          for (b = 2; b <= parts[pkg]; b++) if (pw[pkg, b] < pw[pkg, best]) best = b
          pw[pkg, best] += $1
          names[pkg, best] = names[pkg, best] (names[pkg, best] == "" ? "" : "|") $3
        }
        END {
          for (i = 1; i <= np; i++) for (b = 1; b <= parts[order[i]]; b++)
            if (names[order[i], b] != "") items[++n] = pw[order[i], b] "\t" order[i] "\t^(" names[order[i], b] ")$"
          for (i = 1; i <= n; i++) print items[i]
        }
      ' |
      sort -t "$(printf '\t')" -k1,1nr -k2,2 -k3,3 |
      awk -F '\t' -v total="$total" -v index_="$index" '
        {
          best = 1
          for (s = 2; s <= total; s++) if (load[s] < load[best]) best = s
          load[best] += $1
          if (best == index_) print "./" $2 ($3 == "" ? "" : "\t" $3)
        }
        # CI_SHARD_LOADS=1 shows the expected seconds of every shard, to see the balance
        END { if (ENVIRON["CI_SHARD_LOADS"] == "1") for (s = 1; s <= total; s++) printf "shard %d: %.0f s\n", s, load[s] > "/dev/stderr" }'
    ;;
  run)
    whole=()
    parts=()
    while IFS= read -r line; do
      case "$line" in
        *"$(printf '\t')"*) parts+=("$line") ;;
        '') ;;
        *) whole+=("$line") ;;
      esac
    done < <("$0" pkgs "$index" "$total")
    if [ "${#whole[@]}" -gt 0 ]; then
      go test -race -count=1 "${whole[@]}"
    fi
    i=0
    while [ "$i" -lt "${#parts[@]}" ]; do
      pkg="${parts[$i]%%$'\t'*}"
      regex="${parts[$i]#*$'\t'}"
      go test -race -count=1 -run "$regex" "$pkg"
      i=$((i + 1))
    done
    ;;
  webui)
    grep -h '^func Test[A-Za-z0-9_]*(t \*testing\.T)' internal/webui/*_test.go |
      sed -E 's/^func (Test[A-Za-z0-9_]*)\(.*/\1/' | sort -u |
      awk '
        FNR == NR { if ($0 !~ /^#/ && NF == 2) w[$1] = $2; next }
        { print (($0 in w) ? w[$0] : 0.3), $0 }
      ' scripts/ci-webui-weights.txt - |
      sort -k1,1nr -k2,2 |
      awk -v total="$total" -v index_="$index" '
        {
          best = 1
          for (s = 2; s <= total; s++) if (load[s] < load[best]) best = s
          load[best] += $1
          if (best == index_) names = names (names == "" ? "" : "|") $2
        }
        END { if (names == "") names = "NoTestInThisShard"; print "^(" names ")$" }'
    ;;
esac
