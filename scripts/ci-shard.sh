#!/usr/bin/env bash
# Splits CI's Go tests into shards that run in parallel jobs.
#
#   scripts/ci-shard.sh pkgs  INDEX TOTAL   the packages of shard INDEX (1..TOTAL), one per line
#   scripts/ci-shard.sh webui INDEX TOTAL   a -run regex for the internal/webui tests of that shard
#
# pkgs balances every package except internal/webui by the seconds in
# scripts/ci-weights.txt (heaviest first, each to the lightest shard); webui does the same
# with its tests and scripts/ci-webui-weights.txt. Both are computed from the source, so a new package or test is
# in exactly one shard without editing anything; scripts/test-ci-shard.sh checks that.
set -euo pipefail

kind="${1:-}" index="${2:-}" total="${3:-}"
case "$kind" in pkgs | webui) ;; *) echo "usage: $0 pkgs|webui INDEX TOTAL" >&2; exit 2 ;; esac
case "$index$total" in '' | *[!0-9]*) echo "usage: $0 pkgs|webui INDEX TOTAL" >&2; exit 2 ;; esac
if [ "$index" -lt 1 ] || [ "$index" -gt "$total" ]; then
  echo "shard $index is outside 1..$total" >&2
  exit 2
fi

root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
module="$(go list -m)"

case "$kind" in
  pkgs)
    go list ./... | grep -vx "$module/internal/webui" | sed "s#^$module/##" |
      awk -v total="$total" -v index_="$index" '
        FNR == NR { if ($0 !~ /^#/ && NF == 2) w[$1] = $2; next }
        { print (($0 in w) ? w[$0] : 5), $0 }
      ' scripts/ci-weights.txt - |
      sort -k1,1nr -k2,2 |
      awk -v total="$total" -v index_="$index" '
        {
          best = 1
          for (s = 2; s <= total; s++) if (load[s] < load[best]) best = s
          load[best] += $1
          if (best == index_) print "./" $2
        }'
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
