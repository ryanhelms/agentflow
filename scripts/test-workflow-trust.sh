#!/usr/bin/env bash
set -euo pipefail
root=$(cd "$(dirname "$0")/.." && pwd)
fixture=$(mktemp -d)
trap 'rm -rf "$fixture"' EXIT
export HEAD_SHA=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
export BASE_SHA=bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb
export GITHUB_REPOSITORY=fixture/consumer GITHUB_REPOSITORY_ID=123 GITHUB_RUN_ID=98
export GITHUB_SERVER_URL=https://github.example.invalid RUNNER_TEMP="$fixture"
export GITHUB_EVENT_PATH="$fixture/event.json" GITHUB_EVENT_NAME=pull_request
export PATH="$fixture:$PATH"

cat > "$fixture/gh" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
[[ "$1" == api ]]
case "$2" in
  repos/fixture/consumer) printf '%s\n' '{"id":123,"default_branch":"main"}' ;;
  repos/fixture/consumer/branches/*)
    [[ "$3" == --jq && "$4" == .commit.sha ]]
    printf '%s\n' "$HEAD_SHA"
    ;;
  repos/fixture/consumer/releases/tags/v1.0.0) printf '%s\n' '{"tag_name":"v1.0.0","draft":false}' ;;
  repos/fixture/consumer/commits/refs%2Ftags%2Fv1.0.0)
    [[ "$3" == --jq && "$4" == .sha ]]
    printf '%s\n' "$BASE_SHA"
    ;;
  "repos/fixture/consumer/compare/$BASE_SHA...$HEAD_SHA")
    status=${FIXTURE_COMPARE:-ahead}
    printf '{"status":"%s","merge_base_commit":{"sha":"%s"}}\n' "$status" "$BASE_SHA"
    ;;
  "repos/fixture/consumer/commits/$BASE_SHA") printf '%s\n' "$BASE_SHA" ;;
  "repos/fixture/consumer/commits/$HEAD_SHA") printf '%040d\n' 1 ;;
  repos/fixture/consumer/git/trees/*)
    case "${2##*/}" in
      "$(printf '%040d' 1)") entries=$(printf '[{"path":"%s","sha":"%040d","type":"tree","mode":"040000"}]' "${FIXTURE_CONFIG_DIR:-.agentflow}" 2) ;;
      "$(printf '%040d' 2)") entries=$(printf '[{"path":"config.yml","sha":"%040d","type":"blob","mode":"100644"},{"path":"providers","sha":"%040d","type":"tree","mode":"040000"}]' 4 3) ;;
      "$(printf '%040d' 3)") entries=$(printf '[{"path":"fixture.yaml","sha":"%040d","type":"blob","mode":"100644"},{"path":"link.yml","type":"blob","mode":"120000"},{"path":"readme.txt","type":"blob","mode":"100644"}]' 5) ;;
      *) exit 1 ;;
    esac
    printf '{"truncated":false,"tree":%s}\n' "$entries"
    ;;
  "repos/fixture/consumer/git/blobs/$(printf '%040d' 4)"|"repos/fixture/consumer/git/blobs/$(printf '%040d' 5)")
    printf '%s\n' '{"encoding":"base64","content":"e30K"}'
    ;;
  *) echo "unexpected fixture request: $2" >&2; exit 1 ;;
esac
SH
chmod 700 "$fixture/gh"

printf '{"pull_request":{"base":{"ref":"main","sha":"%s","repo":{"id":123}}}}\n' "$BASE_SHA" > "$GITHUB_EVENT_PATH"
revision="$root/bin/reviewed-revision.sh"
[[ $("$revision" default) == "$HEAD_SHA" ]]
[[ $("$revision" pr-base) == "$BASE_SHA" ]]
[[ $(GITHUB_EVENT_NAME=push "$revision" pr-base) == "$HEAD_SHA" ]]
[[ $("$revision" release v1.0.0) == "$BASE_SHA" ]]
if FIXTURE_COMPARE=diverged "$revision" release v1.0.0 > /dev/null 2> "$fixture/error"; then
  echo 'release revision outside default history was accepted' >&2; exit 1
fi
grep -q 'outside the approved branch history' "$fixture/error"
printf '{"pull_request":{"base":{"ref":"main","sha":"%s","repo":{"id":456}}}}\n' "$BASE_SHA" > "$GITHUB_EVENT_PATH"
if "$revision" pr-base > /dev/null 2> "$fixture/error"; then
  echo 'foreign pull request base was accepted' >&2; exit 1
fi
grep -q 'base repository did not match' "$fixture/error"

export PATH="$root/bin:$PATH"
config=$(reviewed-config.sh)
grep -Fx '{}' "$config/.agentflow/config.yml" > /dev/null
grep -Fx '{}' "$config/.agentflow/providers/fixture.yaml" > /dev/null
[[ ! -e "$config/.agentflow/providers/link.yml" && ! -e "$config/.agentflow/providers/readme.txt" ]]
[[ $(git -C "$config" remote get-url origin) == "$GITHUB_SERVER_URL/$GITHUB_REPOSITORY.git" ]]
legacy=$(FIXTURE_CONFIG_DIR=.devflow reviewed-config.sh)
grep -Fx '{}' "$legacy/.devflow/config.yml" > /dev/null
grep -Fx '{}' "$legacy/.devflow/providers/fixture.yaml" > /dev/null
[[ ! -e "$legacy/.agentflow" ]]


(
  export GITHUB_SERVER_URL="file://$fixture"
  remote="$fixture/$GITHUB_REPOSITORY.git"
  git init --quiet --initial-branch=main "$remote"
  cd "$remote"
  git config user.name 'Workflow Fixture'
  git config user.email 'workflow@example.invalid'
  git config core.hooksPath /dev/null
  mkdir -p .agentflow/tasks
  printf '%s\n' 'reviewed task fixture' > .agentflow/tasks/task.md
  git add .agentflow/tasks/task.md
  git commit --quiet -m 'fixture base'
  worktree_base=$(git rev-parse HEAD)
  printf '%s\n' 'later task fixture' > .agentflow/tasks/task.md
  git commit --quiet -am 'fixture branch advances'
  worktree_head=$(git rev-parse HEAD)
  printf '{"pull_request":{"base":{"ref":"main","sha":"%s","repo":{"id":123}}}}\n' "$worktree_base" > "$GITHUB_EVENT_PATH"
  source=$(BASE_SHA="$worktree_base" HEAD_SHA="$worktree_head" reviewed-worktree.sh)
  [[ $(git -C "$source" rev-parse HEAD) == "$worktree_base" ]]
  grep -Fx 'reviewed task fixture' "$source/.agentflow/tasks/task.md" > /dev/null
  if git -C "$source" config --local --get credential.helper; then
    echo 'the fetch credential helper was persisted' >&2; exit 1
  fi
)

artifacts="$fixture/artifacts"
mkdir -p "$artifacts/binaries"
printf '%s\n' 'fixture archive data' > "$artifacts/binaries/example.tar.gz"
guard="$root/bin/release-artifacts.sh"
export AGENTFLOW_RELEASE_SHA="$BASE_SHA" TAG=v1.0.0
"$guard" record "$artifacts"
"$guard" verify "$artifacts"
touch "$artifacts/binaries/unexpected.txt"
if "$guard" verify "$artifacts" 2> "$fixture/error"; then
  echo 'unexpected artifact file was accepted' >&2; exit 1
fi
grep -q 'unexpected file in release artifacts' "$fixture/error"
rm "$artifacts/binaries/unexpected.txt"
touch "$artifacts/unexpected.txt"
if "$guard" verify "$artifacts" 2> "$fixture/error"; then
  echo 'unexpected artifact root entry was accepted' >&2; exit 1
fi
grep -q 'unexpected file in release artifacts' "$fixture/error"
rm "$artifacts/unexpected.txt"
if AGENTFLOW_RELEASE_SHA="$HEAD_SHA" "$guard" verify "$artifacts" 2> "$fixture/error"; then
  echo 'artifact from a different revision was accepted' >&2; exit 1
fi
grep -q 'source or checksums did not match' "$fixture/error"
if GITHUB_RUN_ID=99 "$guard" verify "$artifacts" 2> "$fixture/error"; then
  echo 'artifact from a different run was accepted' >&2; exit 1
fi
printf '%s\n' 'changed fixture data' >> "$artifacts/binaries/example.tar.gz"
if "$guard" verify "$artifacts" 2> "$fixture/error"; then
  echo 'changed artifact was accepted' >&2; exit 1
fi
rm "$artifacts/binaries/example.tar.gz"
if "$guard" verify "$artifacts" 2> "$fixture/error"; then
  echo 'missing artifact was accepted' >&2; exit 1
fi
"$guard" record "$artifacts"
"$guard" verify "$artifacts"
printf '%s\n' 'PASS: reviewed revisions and release artifact source and hash validation'

# Execute the workflow's shell steps with a local GitHub API fixture.
workflow="$root/.github/workflows/agentflow-promotion.yml"
ruby -ryaml -e '
  jobs = YAML.safe_load(File.read(ARGV[0])).fetch("jobs")
  File.write(ARGV[1] + "/preview", jobs.fetch("preview").fetch("steps")[0].fetch("run"))
  File.write(ARGV[1] + "/approval", jobs.fetch("open").fetch("steps")[0].fetch("run"))
  File.write(ARGV[1] + "/open", jobs.fetch("open").fetch("steps")[1].fetch("run"))
' "$workflow" "$fixture"

export HEAD_BRANCH=develop BASE_BRANCH=main BOOTSTRAP=false TTL=300
export GITHUB_REF=refs/heads/main GITHUB_SHA="$BASE_SHA" GITHUB_ACTOR_ID=42 REQUESTER_ID=42
export GITHUB_OUTPUT="$fixture/output" GITHUB_STEP_SUMMARY="$fixture/summary"
export ENVIRONMENT_ID=100 FIXTURE_PR_LOG="$fixture/pull-requests"
# A dummy value so the workflow enforces the presence of its credential.
export GH_TOKEN=fixture

cat > "$fixture/gh" <<'SH'
#!/usr/bin/env bash
set -euo pipefail
[[ "$1" == api ]]
shift
case "$1" in
  repos/fixture/consumer/environments/agentflow-promotion)
    printf '{"id":100,"deployment_branch_policy":{"custom_branch_policies":true},"protection_rules":[{"type":"required_reviewers","prevent_self_review":%s,"reviewers":[{"type":"User"}]}]}\n' "${FIXTURE_SELF_REVIEW_BLOCKED:-true}"
    ;;
  repos/fixture/consumer/environments/agentflow-promotion/deployment-branch-policies)
    printf '{"total_count":1,"branch_policies":[{"type":"%s","name":"main"}]}\n' "${FIXTURE_POLICY_TYPE:-branch}"
    ;;
  repos/fixture/consumer/branches/develop) printf '%s\n' "${FIXTURE_MOVED_HEAD:-$HEAD_SHA}" ;;
  repos/fixture/consumer/branches/main)
    if [[ "${2:-}" == --jq ]]; then
      printf '%s\n' "${FIXTURE_MOVED_BASE:-$BASE_SHA}"
    else
      printf '{"protected":%s,"commit":{"sha":"%s"}}\n' "${FIXTURE_BASE_PROTECTED:-true}" "${FIXTURE_MOVED_BASE:-$BASE_SHA}"
    fi
    ;;
  "repos/fixture/consumer/git/trees/$BASE_SHA")
    printf '%s\n' '{"truncated":false,"tree":[{"path":".agentflow","sha":"root"}]}'
    ;;
  repos/fixture/consumer/git/trees/root)
    printf '%s\n' '{"truncated":false,"tree":[{"path":"config.yml","type":"blob","sha":"policy"}]}'
    ;;
  "repos/fixture/consumer/contents/.agentflow/config.yml?ref=$BASE_SHA")
    printf 'policy: {allow_agent_promotion: %s}\n' "${FIXTURE_OPT_IN:-true}" | base64
    ;;
  "repos/fixture/consumer/actions/runs/$GITHUB_RUN_ID/approvals")
    printf '[{"state":"approved","user":{"id":%s,"type":"User"},"environments":[{"id":%s,"name":"agentflow-promotion"}]}]\n' "${FIXTURE_REVIEWER:-88}" "${FIXTURE_ENVIRONMENT:-100}"
    ;;
  --method)
    case "$2 $3" in
      'POST repos/fixture/consumer/pulls')
        printf '%s\n' open >> "$FIXTURE_PR_LOG"
        printf '{"number":1,"head":{"sha":"%s","ref":"develop","repo":{"full_name":"fixture/consumer"}},"base":{"sha":"%s","ref":"main","repo":{"full_name":"fixture/consumer"}},"html_url":"https://github.example.invalid/fixture/consumer/pull/1"}\n' "${FIXTURE_RETURNED_HEAD:-$HEAD_SHA}" "$BASE_SHA"
        ;;
      'PATCH repos/fixture/consumer/pulls/1')
        [[ "$4 $5" == "-f state=closed" ]]
        printf '%s\n' closed >> "$FIXTURE_PR_LOG"
        ;;
      *) exit 1 ;;
    esac
    ;;
  *) echo "unexpected fixture request: $1" >&2; exit 1 ;;
esac
SH

reject() {
  if "$@" > "$fixture/rejected" 2>&1; then
    printf 'unexpectedly accepted: %s\n' "$*" >&2
    exit 1
  fi
}

reject env REQUESTER_ID=43 bash "$fixture/preview"
reject env FIXTURE_SELF_REVIEW_BLOCKED=false bash "$fixture/preview"
reject env FIXTURE_POLICY_TYPE=tag bash "$fixture/preview"
reject env FIXTURE_BASE_PROTECTED=false bash "$fixture/preview"
reject env FIXTURE_OPT_IN=false bash "$fixture/preview"
bash "$fixture/preview"
grep -Fx 'environment_id=100' "$GITHUB_OUTPUT" > /dev/null
grep -F "$BASE_SHA...$HEAD_SHA" "$GITHUB_STEP_SUMMARY" > /dev/null
export DEADLINE
DEADLINE=$(sed -n 's/^deadline=//p' "$GITHUB_OUTPUT")

reject env FIXTURE_REVIEWER="$GITHUB_ACTOR_ID" bash "$fixture/approval"
reject env FIXTURE_ENVIRONMENT=101 bash "$fixture/approval"
reject env GH_TOKEN= bash "$fixture/open"
reject env DEADLINE=1 bash "$fixture/open"
reject env FIXTURE_MOVED_HEAD="$BASE_SHA" bash "$fixture/open"
reject env FIXTURE_MOVED_BASE="$HEAD_SHA" bash "$fixture/open"
[[ ! -e "$FIXTURE_PR_LOG" ]]
bash "$fixture/approval"
bash "$fixture/open"
[[ $(cat "$FIXTURE_PR_LOG") == open ]]
reject env FIXTURE_RETURNED_HEAD="$BASE_SHA" bash "$fixture/open"
[[ $(tail -n 1 "$FIXTURE_PR_LOG") == closed ]]
printf '%s\n' 'PASS: promotion requires isolated GitHub approval of the exact revisions'
