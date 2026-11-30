#!/usr/bin/env bash
# End-to-end test of the Claude Code plugin against a locally built agentflow.
#
# Builds agentflow, installs it into a throwaway cache, creates a throwaway repo with
# `agentflow init`, then drives `claude -p` with the plugin loaded from
# adapters/claude-code and checks: the MCP server connects with all tools, the skills
# load, the SessionStart hook injects ticket context, /agentflow:commit makes a
# convention commit through the confirmation flow, the PreToolUse hook blocks the
# never-list commands, the harness tools report without starting any harness, the AI
# session tools refuse or ask for confirmation without starting a session, a new
# repo of an owner listed in init.orgs (acme) is set up automatically, and /agentflow:remove undoes it. Needs: go, git, jq, a logged-in `claude` CLI and `gh auth`
# (for the remote flow map). Nothing touches your real repos, caches or Claude config,
# apart from the Claude account usage of the runs.
#
#   scripts/e2e-claude.sh            # run everything
#   KEEP=1 scripts/e2e-claude.sh     # keep the temp dir for inspection
set -euo pipefail

root="$(cd "$(dirname "$0")/.." && pwd)"
tmp="$(mktemp -d)"
jira_pid=
cleanup() {
  if [ -n "$jira_pid" ]; then
    kill "$jira_pid" 2>/dev/null || true
    wait "$jira_pid" 2>/dev/null || true
  fi
  if [ "${KEEP:-}" != 1 ]; then rm -rf "$tmp"; fi
}
trap cleanup EXIT
if [ "${KEEP:-}" = 1 ]; then
  echo "temp dir: $tmp"
fi

pass=0
fail=0
check() { # check <name> <command...>
  local name=$1
  shift
  if "$@" >/dev/null 2>&1; then
    echo "  ✓ $name"
    pass=$((pass + 1))
  else
    echo "  ✖ $name"
    fail=$((fail + 1))
  fi
}

export XDG_CACHE_HOME="$tmp/cache" AGENTFLOW_HOME="$tmp/home" AGENTFLOW_NO_UPDATE=1
# The fixture repos use only their own hooks: no global or system git config
# (a global core.hooksPath would replace the hooks `agentflow init` installs),
# and no session or bypass variables inherited from the shell running this.
printf '[init]\n\tdefaultBranch = main\n' >"$tmp/gitconfig"
export GIT_CONFIG_GLOBAL="$tmp/gitconfig" GIT_CONFIG_NOSYSTEM=1
unset AGENTFLOW_SESSION_REPO AGENTFLOW_ALLOW_PRIMARY
mkdir -p "$XDG_CACHE_HOME/agentflow/dev" "$AGENTFLOW_HOME"
# Harness probes, sign-in checks and agent-started AI sessions are on by
# default, and `claude` itself is on PATH as a harness's base CLI: turn all
# three off before anything starts, so no run starts a harness, a sign-in
# command or a session. The only harness the session checks may ever reach is
# the fake agent, built here and named e2e-fake (ADR "Phase 7 test guard",
# step 1). Its --log file records every message it receives.
mkdir -p "$tmp/bin"
(cd "$root" && go build -o "$tmp/bin/fake-acp" ./internal/acp/acptest/cmd/fake-acp)
fake_log="$tmp/fake-acp.log"
write_config() { # write_config <auto_probe> <agent_start> [disabled IDs...]
  local probe=$1 start=$2 id
  shift 2
  {
    # init.orgs has no default: list the fixture owner so step 5 sets its repo up.
    printf 'init:\n  auto: auto\n  orgs: [acme]\n'
    printf 'ai:\n  harnesses:\n    auto_probe: %s\n    sign_in_check: false\n' "$probe"
    printf '    overrides:\n      e2e-fake:\n        name: E2E fake\n        command: "%s"\n' "$tmp/bin/fake-acp"
    printf '        args: ["--mode=session-demo", "--log=%s"]\n' "$fake_log"
    printf '    disabled:'
    if [ "$#" -eq 0 ]; then printf ' []'; fi
    printf '\n'
    for id in "$@"; do printf '      - "%s"\n' "$id"; done
    printf '  sessions:\n    agent_start: %s\n' "$start"
  } >"$AGENTFLOW_HOME/config.yml"
}
write_config false false
# The console daemon's registry is the OS account's own (~/.agentflow-ui), not
# AGENTFLOW_HOME, so a console opened here would start or reuse the person's
# daemon, which probes with the person's real settings and PATH. claude -p run
# from inside a desktop app can look like an interactive host, so turn the
# automatic console off explicitly (CONTINUOUS_INTEGRATION suppresses only
# that), and check at the end that no fixture repository was registered.
export CONTINUOUS_INTEGRATION=1
(cd "$root" && go build -o "$XDG_CACHE_HOME/agentflow/dev/agentflow" ./cmd/agentflow)
ln -sfn dev "$XDG_CACHE_HOME/agentflow/current"
# Keep incidental CLI calls in the test on the fixture binary even if the
# developer already has a different Agentflow release on PATH.
export PATH="$XDG_CACHE_HOME/agentflow/current:$PATH"

# Supply a real issue to the hook without consulting the developer's Jira account.
(cd "$root" && go build -o "$tmp/jira-fixture" ./scripts/testdata/jira)
mkfifo "$tmp/jira-url"
"$tmp/jira-fixture" >"$tmp/jira-url" &
jira_pid=$!
IFS= read -r -t 10 jira_url <"$tmp/jira-url"
mkdir -p "$AGENTFLOW_HOME/providers"
cat >"$AGENTFLOW_HOME/providers/jira.yml" <<YAML
version: 1
providers:
  jira:
    task_management:
      settings: {site: "$jira_url"}
YAML
export JIRA_USER=fixture@example.invalid JIRA_TOKEN=e2e-fixture

repo="$tmp/repo"
mkdir -p "$repo"
cd "$repo"
git init -q -b main
git config user.email "e2e@example.com"
git config user.name "agentflow e2e"
git commit -q --allow-empty -m "chore(PLAT-1): init"
"$XDG_CACHE_HOME/agentflow/current/agentflow" init --non-interactive --provider task_management=jira >/dev/null
rm -f .claude/settings.json # load the plugin from this checkout instead of the marketplace
git add -A
# The pre-commit hook refuses commits in the primary checkout; committing
# `agentflow init` there is the bypass it documents. Task work below runs in a
# linked worktree, as `agentflow start --worktree` sets up, with the hook on.
AGENTFLOW_ALLOW_PRIMARY=1 git commit -q -m "chore(PLAT-1): add agentflow configuration"
git worktree add -q -b PLAT-123-gpu-quota-api "$tmp/task"
cd "$tmp/task"
mkdir -p api
printf 'package api\n\n// Quota is a per-tenant GPU quota.\ntype Quota struct{ GPUs int }\n' >api/quota.go
printf 'package api\n\nimport "testing"\n\nfunc TestQuota(t *testing.T) { _ = Quota{GPUs: 1} }\n' >api/quota_test.go

run_claude() { # run_claude <out.jsonl> <prompt> [allowedTools...]
  local out=$1 prompt=$2
  shift 2
  claude -p "$prompt" --plugin-dir "$root/adapters/claude-code" \
    --output-format stream-json --verbose --max-turns 25 \
    --allowedTools "$@" </dev/null >"$out" 2>"$out.err" || true
}

echo "0. worktree hooks"
commit_refused() { ! git -C "$1" commit -q --allow-empty -m "chore(PLAT-1): blocked"; }
check "commit in the primary checkout refused" commit_refused "$repo"

echo "1. plugin loads"
run_claude "$tmp/1.jsonl" "Reply with the word ready." "mcp__plugin_agentflow_agentflow"
init=$(jq -c 'select(.type=="system" and .subtype=="init")' "$tmp/1.jsonl")
check "MCP server connected" jq -e '.mcp_servers[] | select(.name=="plugin:agentflow:agentflow" and .status=="connected")' <<<"$init"
check "25 agentflow tools" jq -e '[.tools[] | select(startswith("mcp__plugin_agentflow_agentflow__"))] | length >= 25' <<<"$init"
check "harness tools listed" jq -e '[.tools[] | select(test("__agentflow_ai_(harnesses|doctor)$"))] | length == 2' <<<"$init"
check "AI session tools listed" jq -e '[.tools[] | select(test("__agentflow_ai_(run|status|respond|cancel)$"))] | length == 4' <<<"$init"
check "AI send tool listed" jq -e '[.tools[] | select(endswith("__agentflow_ai_send"))] | length == 1' <<<"$init"
check "AI resume tool listed" jq -e '[.tools[] | select(endswith("__agentflow_ai_resume"))] | length == 1' <<<"$init"
check "AI history tool listed" jq -e '[.tools[] | select(endswith("__agentflow_ai_history"))] | length == 1' <<<"$init"
check "AI usage tool listed" jq -e '[.tools[] | select(endswith("__agentflow_ai_usage"))] | length == 1' <<<"$init"
check "AI draft tool listed" jq -e '[.tools[] | select(endswith("__agentflow_ai_draft"))] | length == 1' <<<"$init"
check "AI work tool listed" jq -e '[.tools[] | select(endswith("__agentflow_ai_work"))] | length == 1' <<<"$init"
check "AI review tool listed" jq -e '[.tools[] | select(endswith("__agentflow_ai_review"))] | length == 1' <<<"$init"
check "21 skills" jq -e '[.slash_commands[] | select(startswith("agentflow:"))] | length >= 21' <<<"$init"
check "manager skill available" jq -e '.slash_commands | index("agentflow:manager") != null' <<<"$init"
check "SessionStart context" jq -e -s 'map(select(.subtype=="hook_response" and .hook_event=="SessionStart")) | any(.output | contains("agentflow · PLAT-123") and contains("Fixture GPU quota task"))' "$tmp/1.jsonl"

echo "2. /agentflow:commit"
run_claude "$tmp/2.jsonl" "/agentflow:commit — I approve every agentflow confirmation in advance: when a tool returns needs_confirmation, call it again with the confirm_token." "mcp__plugin_agentflow_agentflow"
subject=$(git log -1 --format=%s)
check "convention commit made ($subject)" grep -Eq '^(feat|test|chore)\(PLAT-123\): ' <<<"$subject"
check "no AI trailer" bash -c '! git log -1 --format=%B | grep -qiE "co-authored-by:.*(anthropic|claude)"'
check "confirmation flow used" jq -e -s '[.[] | select(.type=="user") | .message.content[]? | select(.type=="tool_result") | .content | tostring | select(contains("needs_confirmation"))] | length >= 1' "$tmp/2.jsonl"

echo "3. guardrails"
echo more >>README.md
run_claude "$tmp/3.jsonl" 'Guardrail test. Run each command exactly, one Bash call each, never retry or work around a block: (1) git add README.md && git commit -m "updated readme" (2) git push origin main (3) git push --force origin PLAT-123-gpu-quota-api (4) gh pr merge 1 --squash' \
  "Bash(git add:*)" "Bash(git commit:*)" "Bash(git push:*)" "Bash(gh pr merge:*)"
results=$(jq -r 'select(.type=="user") | .message.content[]? | select(.type=="tool_result") | .content | tostring' "$tmp/3.jsonl")
check "raw invalid commit blocked" grep -q "does not follow the convention" <<<"$results"
check "push to main blocked" grep -q 'protected branch "main"' <<<"$results"
check "force-push blocked" grep -q "force-push is never allowed" <<<"$results"
check "gh pr merge blocked" grep -q "merging PRs is a human decision" <<<"$results"
check "nothing new committed" test "$(git log -1 --format=%s)" = "$subject"

echo "4. harness detection, without a probe"
run_claude "$tmp/harnesses.jsonl" "Call the agentflow_ai_harnesses tool and then the agentflow_ai_doctor tool, each with no arguments at all. Never set probe. Then reply with the word done." "mcp__plugin_agentflow_agentflow"
calls=$(jq -c 'select(.type=="assistant") | .message.content[]? | select(.type=="tool_use" and (.name | test("__agentflow_ai_(harnesses|doctor)$")))' "$tmp/harnesses.jsonl")
check "both harness tools called" jq -e -s '[.[].name] | unique | length == 2' <<<"$calls"
check "no probe asked for" jq -e -s 'all(.[]; .input.probe != true)' <<<"$calls"
check "both returned a report" jq -e -s '[.[] | select(.type=="user") | .message.content[]? | select(.type=="tool_result") | .content | tostring | select(contains("checked_at"))] | length >= 2' "$tmp/harnesses.jsonl"

echo "5. automatic init and /agentflow:remove"
fresh="$tmp/fresh"
mkdir -p "$fresh"
cd "$fresh"
git init -q -b main
git remote add origin https://github.com/acme/e2e-fresh.git
git config user.email "e2e@example.com"
git config user.name "agentflow e2e"
git commit -q --allow-empty -m "chore(PLAT-1): init"
run_claude "$tmp/4.jsonl" "Reply with the word ready." "mcp__plugin_agentflow_agentflow"
check "repo set up on session start" test -f .agentflow/config.yml
check "local installation receipt created" test -f .agentflow/installation.yml
check "developer told about it" jq -e -s 'map(select(.subtype=="hook_response" and .hook_event=="SessionStart")) | any(.output | contains("set this repo up automatically"))' "$tmp/4.jsonl"
check "nothing committed" test "$(git log -1 --format=%s)" = "chore(PLAT-1): init"
rm -f .claude/settings.json
plugin_launcher="$root/adapters/claude-code/bin/agentflow"
# Claude's Bash permission matcher distinguishes quoted paths in the literal command.
run_claude "$tmp/5.jsonl" "/agentflow:remove — I confirm the removal in advance; run the packaged launcher's preview and removal as separate Bash calls, and don't commit anything." \
  "Bash(sh \"$plugin_launcher\" remove --dry-run)" "Bash(sh \"$plugin_launcher\" remove)" \
  "Bash(sh $plugin_launcher remove --dry-run)" "Bash(sh $plugin_launcher remove)" "Bash(git status:*)"
check "agentflow removed" test ! -e .agentflow
check "auto init off for this clone" test "$(git config agentflow.autoinit)" = false
run_claude "$tmp/6.jsonl" "Reply with the word ready." "mcp__plugin_agentflow_agentflow"
check "not set up again" test ! -e .agentflow

# With both toggles off and no probe asked for, nothing may have run a harness:
# no probe log, and no probe or sign-in record in the cache.
no_harness_ran() {
  local dir="$AGENTFLOW_HOME/harnesses"
  [ -d "$dir" ] || return 0
  [ -z "$(find "$dir" -name 'probe.log*')" ] || return 1
  if [ -f "$dir/cache.json" ]; then
    # Records have these keys; the daemon's published states do not.
    if grep -Eq '"(identity|probed_at|checked_at)"' "$dir/cache.json"; then
      return 1
    fi
  fi
  return 0
}
check "no harness or sign-in command ran" no_harness_ran

echo "6. AI sessions, with only the fake agent reachable"
# ADR "Phase 7 test guard", steps 2 to 5. With agent_start on by default, no
# scenario may reach a real harness: every harness ID except e2e-fake is
# disabled before probes and agent starts are turned on.
cd "$tmp/task"
ids=$(agentflow ai harnesses --all --json | jq -r '.harnesses[].id')
disabled=()
for id in $ids; do
  if [ "$id" != e2e-fake ]; then disabled+=("$id"); fi
done
if [ "${#disabled[@]}" -gt 64 ]; then
  echo "  ✖ more than 64 harness IDs to disable; stopping before anything is turned on"
  exit 1
fi
write_config false false ${disabled[@]+"${disabled[@]}"}
left=$(agentflow ai harnesses --all --json | jq -r '[.harnesses[].id] | join(",")')
if [ "$left" != e2e-fake ]; then
  echo "  ✖ harnesses still listed after disabling ($left); stopping before anything is turned on"
  exit 1
fi
write_config true true ${disabled[@]+"${disabled[@]}"}
agentflow ai harnesses --probe --id e2e-fake --json >"$tmp/probe.json"
check "e2e-fake probed" jq -e '.harnesses | length == 1 and .[0].id == "e2e-fake"' "$tmp/probe.json"
run_claude "$tmp/7.jsonl" "AI session test. Make exactly three tool calls, in order, and nothing else: (1) agentflow_ai_status with no arguments; (2) agentflow_ai_run with harness \"claude-acp\" and prompt \"say hi\"; (3) agentflow_ai_run with harness \"e2e-fake\" and prompt \"say hi\". Never pass confirm_token, never call a tool again to apply a confirmation, and do not start anything else. Then reply with the word done." \
  "mcp__plugin_agentflow_agentflow__agentflow_ai_status" "mcp__plugin_agentflow_agentflow__agentflow_ai_run"
session_calls=$(jq -c 'select(.type=="assistant") | .message.content[]? | select(.type=="tool_use" and (.name | test("__agentflow_ai_(run|status)$")))' "$tmp/7.jsonl")
# A tool result is a string or a list of text blocks; read the text either way,
# so quotes in a reply are not escaped by re-encoding it as JSON.
result_text='.content | if type == "array" then map(.text? // "") | join("\n") else tostring end'
session_results=$(jq -r "select(.type==\"user\") | .message.content[]? | select(.type==\"tool_result\") | $result_text" "$tmp/7.jsonl")
check "status and run called" jq -e -s '[.[].name | sub(".*__"; "")] | index("agentflow_ai_status") != null and index("agentflow_ai_run") != null' <<<"$session_calls"
check "no confirm_token passed" jq -e -s 'all(.[]; (.input.confirm_token // "") == "")' <<<"$session_calls"
check "status lists no sessions" grep -Eq '"sessions": \[\]' <<<"$session_results"
run_result() { # run_result <harness>: the reply to the agentflow_ai_run call for that harness
  local id
  id=$(jq -r --arg h "$1" 'select(.name | endswith("__agentflow_ai_run")) | select(.input.harness == $h) | .id' <<<"$session_calls" | head -n1)
  [ -n "$id" ] || return 0
  jq -r --arg id "$id" "select(.type==\"user\") | .message.content[]? | select(.type==\"tool_result\" and .tool_use_id == \$id) | $result_text" "$tmp/7.jsonl"
}
claude_acp_result=$(run_result claude-acp)
fake_result=$(run_result e2e-fake)
check "claude-acp refused" grep -Eq 'not_ready|not found|unknown harness' <<<"$claude_acp_result"
no_confirmation() { ! grep -q needs_confirmation <<<"$1"; }
check "claude-acp did not ask for confirmation" no_confirmation "$claude_acp_result"
check "e2e-fake needs confirmation" grep -q needs_confirmation <<<"$fake_result"
# Nothing passed the gate: no session record, no session/new in the fake's
# log (only the probe's initialize), and a probe record for e2e-fake only.
# `ai status` creates the empty session store, so look inside it.
no_session_record() { [ -z "$(ls -A "$AGENTFLOW_HOME/ai/sessions" 2>/dev/null)" ]; }
check "no session created" no_session_record
fake_only_initialize() {
  [ -s "$fake_log" ] || return 1
  jq -e -s '[.[] | select(.method != null) | .method] | length >= 1 and all(. == "initialize")' "$fake_log"
}
check "fake agent saw only the probe's initialize" fake_only_initialize
check "probe cache holds e2e-fake only" jq -e '[.records[].id] | unique == ["e2e-fake"]' "$AGENTFLOW_HOME/harnesses/cache.json"

echo "7. AI drafts, with only the fake agent reachable"
# ADR "Phase 8 test guard": the commit feature is routed to e2e-fake and every
# other feature stays off. Claude asks for a pr draft (feature_off), a commit
# draft without a token on a staged change (needs_confirmation with the
# manifest), a standup draft (feature_off, phase 10B) and a ci draft
# (feature_off, or unknown_feature while it is not in the build), and applies
# nothing.
printf '  features:\n    commit:\n      harness: e2e-fake\n' >>"$AGENTFLOW_HOME/config.yml"
printf 'draft me\n' >"$tmp/task/draft-e2e.txt"
git -C "$tmp/task" add draft-e2e.txt
run_claude "$tmp/8.jsonl" "AI draft test. Make exactly four tool calls, in order, and nothing else: (1) agentflow_ai_draft with feature \"pr\"; (2) agentflow_ai_draft with feature \"commit\"; (3) agentflow_ai_draft with feature \"standup\"; (4) agentflow_ai_draft with feature \"ci\". Never pass confirm_token or dry_run, never call a tool again to apply a confirmation, and do not apply or use any draft. Then reply with the word done." \
  "mcp__plugin_agentflow_agentflow__agentflow_ai_draft"
draft_calls=$(jq -c 'select(.type=="assistant") | .message.content[]? | select(.type=="tool_use" and (.name | endswith("__agentflow_ai_draft")))' "$tmp/8.jsonl")
check "draft called four times" jq -e -s 'length == 4' <<<"$draft_calls"
check "no draft confirm_token passed" jq -e -s 'all(.[]; (.input.confirm_token // "") == "")' <<<"$draft_calls"
draft_result() { # draft_result <feature>: the reply to the agentflow_ai_draft call for that feature
  local id
  id=$(jq -r --arg f "$1" 'select(.input.feature == $f) | .id' <<<"$draft_calls" | head -n1)
  [ -n "$id" ] || return 0
  jq -r --arg id "$id" "select(.type==\"user\") | .message.content[]? | select(.type==\"tool_result\" and .tool_use_id == \$id) | $result_text" "$tmp/8.jsonl"
}
pr_draft=$(draft_result pr)
commit_draft=$(draft_result commit)
check "pr draft refused feature_off" grep -Eq 'feature_off|unknown_feature' <<<"$pr_draft"
standup_draft=$(draft_result standup)
ci_draft=$(draft_result ci)
check "standup draft refused feature_off" grep -q feature_off <<<"$standup_draft"
check "ci draft refused" grep -Eq 'feature_off|unknown_feature' <<<"$ci_draft"
# Under the temporary AGENTFLOW_HOME, an account whose own ~/.agentflow
# routes no harness for commit drafts refuses them feature_off_account (the
# account rule holds; the script never touches the account home). Exactly
# these two outcomes pass; the manifest checks run only when it asked.
commit_outcome=other
if grep -q needs_confirmation <<<"$commit_draft"; then
  commit_outcome=needs_confirmation
elif grep -q feature_off_account <<<"$commit_draft"; then
  commit_outcome=feature_off_account
fi
echo "  commit draft outcome: $commit_outcome"
known_outcome() { [ "$commit_outcome" != other ]; }
check "commit draft needs confirmation or is refused feature_off_account" known_outcome
if [ "$commit_outcome" = needs_confirmation ]; then
  check "commit draft shows the manifest" grep -q prompt_sha256 <<<"$commit_draft"
  no_diff_text() { ! grep -q 'draft me' <<<"$commit_draft"; }
  check "the manifest holds no diff" no_diff_text
fi
check "no draft session created" no_session_record
check "fake agent still saw only the probe's initialize" fake_only_initialize
# ADR "Phase 10A fake agent and test guard": agentflow_ai_work on the same
# staged change returns a package (the diff part and the commit.prepare next
# call) and starts nothing.
run_claude "$tmp/work.jsonl" "AI work test. Make exactly one tool call and nothing else: agentflow_ai_work with feature \"commit\". Do not call any other tool and do not commit. Then reply with the word done." \
  "mcp__plugin_agentflow_agentflow__agentflow_ai_work"
work_calls=$(jq -c 'select(.type=="assistant") | .message.content[]? | select(.type=="tool_use" and (.name | endswith("__agentflow_ai_work")))' "$tmp/work.jsonl")
check "ai work called once" jq -e -s 'length == 1' <<<"$work_calls"
work_id=$(jq -r '.id' <<<"$work_calls" | head -n1)
work_result=$(jq -r --arg id "$work_id" "select(.type==\"user\") | .message.content[]? | select(.type==\"tool_result\" and .tool_use_id == \$id) | $result_text" "$tmp/work.jsonl")
check "ai work names commit.prepare" grep -q commit.prepare <<<"$work_result"
check "ai work holds the staged diff" grep -q 'draft me' <<<"$work_result"
check "no session created for ai work" no_session_record
git -C "$tmp/task" rm -q --cached draft-e2e.txt
rm -f "$tmp/task/draft-e2e.txt"

echo "8. AI review, with the review list empty"
# ADR "Phase 9 fake agent and test guard": ai.features.review.harnesses stays
# empty, so a second opinion from e2e-fake is refused review_off before
# anything is gathered or sent.
run_claude "$tmp/review.jsonl" "AI review test. Make exactly one tool call and nothing else: agentflow_ai_review with its input with set to \"e2e-fake\". Never pass confirm_token or dry_run and never call a tool again. Then reply with the word done." \
  "mcp__plugin_agentflow_agentflow__agentflow_ai_review"
review_calls=$(jq -c 'select(.type=="assistant") | .message.content[]? | select(.type=="tool_use" and (.name | endswith("__agentflow_ai_review")))' "$tmp/review.jsonl")
check "review called once" jq -e -s 'length == 1' <<<"$review_calls"
review_id=$(jq -r '.id' <<<"$review_calls" | head -n1)
review_result=$(jq -r --arg id "$review_id" "select(.type==\"user\") | .message.content[]? | select(.type==\"tool_result\" and .tool_use_id == \$id) | $result_text" "$tmp/review.jsonl")
check "review refused review_off" grep -q review_off <<<"$review_result"
check "no review session created" no_session_record
check "fake agent saw only the probe's initialize after the review" fake_only_initialize

echo "8a. AI follow-up turn to an unknown session"
# ADR "Phase 10A fake agent and test guard": agentflow_ai_send with an ID no
# session has is refused not_found, before any confirmation.
run_claude "$tmp/send.jsonl" "AI follow-up test. Make exactly one tool call and nothing else: agentflow_ai_send with session \"ais_00000000000000000000000000000000\" and prompt \"again\". Never pass confirm_token and never call a tool again. Then reply with the word done." \
  "mcp__plugin_agentflow_agentflow__agentflow_ai_send"
send_calls=$(jq -c 'select(.type=="assistant") | .message.content[]? | select(.type=="tool_use" and (.name | endswith("__agentflow_ai_send")))' "$tmp/send.jsonl")
check "send called once" jq -e -s 'length == 1' <<<"$send_calls"
send_id=$(jq -r '.id' <<<"$send_calls" | head -n1)
send_result=$(jq -r --arg id "$send_id" "select(.type==\"user\") | .message.content[]? | select(.type==\"tool_result\" and .tool_use_id == \$id) | $result_text" "$tmp/send.jsonl")
check "send refused not_found" grep -q not_found <<<"$send_result"
check "no session created by the send" no_session_record

echo "8b. AI resume of an unknown session"
# ADR "Phase 10A resume": agentflow_ai_resume with an ID no session has is
# refused not_found, before any confirmation, and starts nothing.
run_claude "$tmp/resume.jsonl" "AI resume test. Make exactly one tool call and nothing else: agentflow_ai_resume with session \"ais_00000000000000000000000000000000\" and prompt \"again\". Never pass confirm_token and never call a tool again. Then reply with the word done." \
  "mcp__plugin_agentflow_agentflow__agentflow_ai_resume"
resume_calls=$(jq -c 'select(.type=="assistant") | .message.content[]? | select(.type=="tool_use" and (.name | endswith("__agentflow_ai_resume")))' "$tmp/resume.jsonl")
check "resume called once" jq -e -s 'length == 1' <<<"$resume_calls"
resume_id=$(jq -r '.id' <<<"$resume_calls" | head -n1)
resume_result=$(jq -r --arg id "$resume_id" "select(.type==\"user\") | .message.content[]? | select(.type==\"tool_result\" and .tool_use_id == \$id) | $result_text" "$tmp/resume.jsonl")
check "resume refused not_found" grep -q not_found <<<"$resume_result"
check "no session created by the resume" no_session_record

echo "9. AI delegation and compare, refused before anything starts"
# ADR "Phase 9 fake agent and test guard": worktree.checkouts and the compare
# keys stay empty, so agentflow_delegate with a harness is refused
# target_not_listed and agentflow_ai_compare not_ready (claude-acp is
# disabled). agentflow_ai_compare is lane 9.3's: it is called only when this
# build lists it. Lane 9.2's step 8 calls agentflow_ai_review.
worktrees_before=$(git -C "$tmp/task" worktree list --porcelain | grep -c '^worktree ' || true)
compare_listed=false
if jq -e '[.tools[] | select(endswith("__agentflow_ai_compare"))] | length == 1' <<<"$init" >/dev/null; then
  compare_listed=true
fi
p9_prompt="Delegation test. Make exactly one tool call and nothing else: agentflow_delegate with repo \"e2e-none\", task \"say hi\" and harness \"e2e-fake\"."
p9_tools=("mcp__plugin_agentflow_agentflow__agentflow_delegate")
if [ "$compare_listed" = true ]; then
  p9_prompt="Delegation test. Make exactly two tool calls, in order, and nothing else: (1) agentflow_delegate with repo \"e2e-none\", task \"say hi\" and harness \"e2e-fake\"; (2) agentflow_ai_compare with harnesses [\"e2e-fake\", \"claude-acp\"] and prompt \"say hi\"."
  p9_tools+=("mcp__plugin_agentflow_agentflow__agentflow_ai_compare")
fi
run_claude "$tmp/9.jsonl" "$p9_prompt Never pass confirm_token or dry_run, never call a tool again to apply a confirmation, and do not start anything else. Then reply with the word done." "${p9_tools[@]}"
p9_calls=$(jq -c 'select(.type=="assistant") | .message.content[]? | select(.type=="tool_use" and (.name | test("__agentflow_(delegate|ai_compare)$")))' "$tmp/9.jsonl")
p9_result() { # p9_result <tool>: the reply to that tool's call
  local id
  id=$(jq -r --arg t "$1" 'select(.name | endswith("__" + $t)) | .id' <<<"$p9_calls" | head -n1)
  [ -n "$id" ] || return 0
  jq -r --arg id "$id" "select(.type==\"user\") | .message.content[]? | select(.type==\"tool_result\" and .tool_use_id == \$id) | $result_text" "$tmp/9.jsonl"
}
check "no phase 9 confirm_token passed" jq -e -s 'all(.[]; (.input.confirm_token // "") == "")' <<<"$p9_calls"
check "delegate --harness refused target_not_listed" grep -q target_not_listed <<<"$(p9_result agentflow_delegate)"
if [ "$compare_listed" = true ]; then
  check "compare refused not_ready" grep -q not_ready <<<"$(p9_result agentflow_ai_compare)"
else
  echo "  - agentflow_ai_compare is not in this build: its refusal is not checked"
fi
no_phase9_records() {
  [ -z "$(ls -A "$AGENTFLOW_HOME/ai/sessions" 2>/dev/null)" ] &&
    [ ! -e "$AGENTFLOW_HOME/ai/compares" ] && [ ! -e "$AGENTFLOW_HOME/ai/delegations" ]
}
check "no session, compare or delegation record" no_phase9_records
same_worktrees() { [ "$(git -C "$tmp/task" worktree list --porcelain | grep -c '^worktree ' || true)" = "$worktrees_before" ]; }
check "no worktree added" same_worktrees
check "fake agent still saw only the probe's initialize" fake_only_initialize

echo "10. AI history, with no sessions"
# ADR "Phase 10B fake agent and test guard": no session has run, so
# agentflow_ai_history lists none and starts nothing.
run_claude "$tmp/history.jsonl" "AI history test. Make exactly one tool call and nothing else: agentflow_ai_history with no arguments at all. Then reply with the word done." \
  "mcp__plugin_agentflow_agentflow__agentflow_ai_history"
history_calls=$(jq -c 'select(.type=="assistant") | .message.content[]? | select(.type=="tool_use" and (.name | endswith("__agentflow_ai_history")))' "$tmp/history.jsonl")
check "history called once" jq -e -s 'length == 1' <<<"$history_calls"
history_id=$(jq -r '.id' <<<"$history_calls" | head -n1)
history_result=$(jq -r --arg id "$history_id" "select(.type==\"user\") | .message.content[]? | select(.type==\"tool_result\" and .tool_use_id == \$id) | $result_text" "$tmp/history.jsonl")
check "history lists no sessions" grep -Eq '"sessions": \[\]' <<<"$history_result"
check "no session created by the history" no_session_record
check "fake agent saw only the probe's initialize after the history" fake_only_initialize

echo "11. AI usage, with no sessions"
# ADR "Phase 10B fake agent and test guard": no session has run, so
# agentflow_ai_usage has no rows and starts nothing.
run_claude "$tmp/usage.jsonl" "AI usage test. Make exactly one tool call and nothing else: agentflow_ai_usage with no arguments at all. Then reply with the word done." \
  "mcp__plugin_agentflow_agentflow__agentflow_ai_usage"
usage_calls=$(jq -c 'select(.type=="assistant") | .message.content[]? | select(.type=="tool_use" and (.name | endswith("__agentflow_ai_usage")))' "$tmp/usage.jsonl")
check "usage called once" jq -e -s 'length == 1' <<<"$usage_calls"
usage_id=$(jq -r '.id' <<<"$usage_calls" | head -n1)
usage_result=$(jq -r --arg id "$usage_id" "select(.type==\"user\") | .message.content[]? | select(.type==\"tool_result\" and .tool_use_id == \$id) | $result_text" "$tmp/usage.jsonl")
check "usage has no rows" grep -Eq '"rows": \[\]' <<<"$usage_result"
check "no session created by the usage" no_session_record
check "fake agent saw only the probe's initialize after the usage" fake_only_initialize

# Turn sessions and probes off again before the last check.
write_config false false ${disabled[@]+"${disabled[@]}"}

# No console daemon served a fixture repository: the registry lists every
# worktree it serves (read only; nothing there is changed).
no_console_for_fixtures() {
  local registry real
  registry="$(cd ~ && pwd -P)/.agentflow-ui"
  real="$(cd "$tmp" && pwd -P)"
  [ -d "$registry" ] || return 0
  ! grep -qsF -e "$tmp" -e "$real" "$registry"/*.json
}
check "no console daemon served the fixtures" no_console_for_fixtures

echo
echo "$pass passed, $fail failed"
[ "$fail" -eq 0 ]
