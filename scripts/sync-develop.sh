#!/usr/bin/env bash
# Brings the current branch up to date with origin/develop without hand-resolving the
# generated console build.
#
#   scripts/sync-develop.sh
#
# It fetches (with the credentials the caller already set up for git) and merges
# origin/develop. When the only conflicts are the generated files (internal/webui/next/**
# and console/src/levels.gen.ts), it regenerates them from the merged source with
# `make console` and commits the merge. Any other conflict stops the script with the merge
# left open for you to resolve. A normal push follows; never force-push.
set -euo pipefail

if [ -n "$(git status --porcelain --untracked-files=no)" ]; then
  echo "sync-develop: the working tree has uncommitted changes; commit or set them aside first" >&2
  exit 1
fi

rebuild() {
  # The generated build must equal what the merged source builds, also when the merge was
  # textually clean (two PRs can each merge cleanly and still disagree about the bundle).
  make console
  git add -A internal/webui/next console/src/levels.gen.ts
}

git fetch origin develop
if git merge --no-edit origin/develop; then
  changed="$(git diff --name-only ORIG_HEAD HEAD)"
  if grep -Eq '^(console/|internal/webui/next/)' <<<"$changed"; then
    rebuild
    if ! git diff --cached --quiet; then
      git commit -m "build(console): rebuild the embedded console"
      echo "sync-develop: merged and rebuilt the console build"
      exit 0
    fi
  fi
  echo "sync-develop: merged cleanly"
  exit 0
fi

generated='^(internal/webui/next/|console/src/levels\.gen\.ts$)'
conflicts="$(git diff --name-only --diff-filter=U)"
other="$(printf '%s\n' "$conflicts" | grep -Ev "$generated" || true)"
if [ -n "$other" ]; then
  echo "sync-develop: conflicts outside the generated console build; resolve them, then run make console and commit:" >&2
  printf '%s\n' "$other" | sed 's/^/  /' >&2
  exit 1
fi

# Only generated files conflict. Take either side to clear the markers, then rebuild them
# from the merged source, which is what they must equal.
printf '%s\n' "$conflicts" | while IFS= read -r f; do
  [ -n "$f" ] || continue
  git checkout --ours -- "$f" 2>/dev/null || git checkout --theirs -- "$f"
done
rebuild
git commit --no-edit
echo "sync-develop: merged and regenerated the console build"
