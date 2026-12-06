#!/usr/bin/env bash
# Every relative link in README.md and docs/ resolves: the file or folder
# exists, and a #fragment names a heading or an id of the page it points at.
# Links to other sites are not checked.
set -euo pipefail
cd "$(dirname "$0")/.."
export LC_ALL=C

# prose prints a Markdown file without fenced code blocks.
prose() {
  awk '/^[[:space:]]*(```|~~~)/ { fenced = !fenced; next } !fenced' "$1"
}

# links prints the link targets of a page, one per line.
links() {
  case "$1" in
    *.md)
      local text
      # A code span is not a link, though a link's text may hold one.
      # shellcheck disable=SC2016 # the pattern is literal backquotes
      text=$(prose "$1" | sed -E 's/`[^`]*`/x/g')
      {
        printf '%s\n' "$text" | grep -oE '\]\([^()[:space:]]*(\([^()]*\))?[^()[:space:]]*([[:space:]]+"[^"]*")?\)' |
          sed -E 's/^\]\(//; s/\)$//; s/[[:space:]]+"[^"]*"$//' || true
        printf '%s\n' "$text" | sed -nE 's/^[[:space:]]{0,3}\[[^]^]+\]:[[:space:]]+([^[:space:]]+).*/\1/p'
        printf '%s\n' "$text" | grep -oE '(href|src)="[^"]*"' | sed -E 's/^(href|src)="//; s/"$//' || true
      } | sed -E 's/^<//; s/>$//'
      ;;
    *)
      # A page that builds links in a script has no target to check.
      { grep -oE '(href|src)="[^"'"'"'+{}$]*"' "$1" || true; } | sed -E 's/^(href|src)="//; s/"$//'
      ;;
  esac
}

# anchors prints the fragments a page answers to.
anchors() {
  { grep -oE '(id|name)="[^"]+"' "$1" || true; } | sed -E 's/^(id|name)="//; s/"$//'
  case "$1" in
    *.md)
      # GitHub's rule: lower case, punctuation dropped, spaces to hyphens, and
      # -1, -2 for a heading that repeats.
      prose "$1" | sed -nE 's/^#{1,6}[[:space:]]+//p' |
        sed -E 's/\[([^]]*)\]\([^)]*\)/\1/g; s/[[:space:]]+#*$//' |
        tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9 _-]//g; s/ /-/g' |
        awk '{ n = seen[$0]++; if (n) print $0 "-" n; else print }'
      ;;
  esac
}

status=0
checked=0
while IFS= read -r -d '' page; do
  [ -f "$page" ] || continue
  while IFS= read -r target; do
    case "$target" in
      '' | [a-zA-Z]*:* | //*) continue ;;
    esac
    checked=$((checked + 1))
    path=${target%%#*}
    path=${path%%\?*}
    fragment=""
    case "$target" in *'#'*) fragment=${target#*#} ;; esac
    case "$path" in
      '') file=$page ;;
      /*) file=.$path ;;
      *) file=$(dirname "$page")/$path ;;
    esac
    if [ ! -e "$file" ]; then
      echo "✖ $page: $target does not exist" >&2
      status=1
      continue
    fi
    case "$file" in
      *.md | *.html)
        # A fragment of an HTML page may be a route its script reads.
        if [ -n "$fragment" ] && [ -f "$file" ] && [ "${file%.md}" != "$file" ] && ! anchors "$file" | grep -qxF -- "$fragment"; then
          echo "✖ $page: $target has no heading or id \"$fragment\"" >&2
          status=1
        fi
        ;;
    esac
  done < <(links "$page")
# docs/artifact/ is the source of docs/blueprint.html, whose links are relative
# to docs/. The built page is output and is not committed (it is git-ignored), so it
# is built here and the built page is the one checked.
done < <({
  git ls-files -z --cached --others --exclude-standard -- README.md 'docs/*.md' 'docs/*.html' ':!:docs/artifact/*'
  scripts/build-blueprint.sh >/dev/null
  printf 'docs/blueprint.html\0'
})

if [ "$checked" = 0 ]; then
  echo "✖ no relative link was found: the check is broken" >&2
  status=1
fi
[ "$status" = 0 ] && echo "✓ $checked relative links resolve"
exit "$status"
