package ops_test

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/ryanhelms/agentflow/internal/app"
	"github.com/ryanhelms/agentflow/internal/policy"
)

func TestAgentPromotionRequiresExactHumanApproval(t *testing.T) {
	const (
		optIn = "agentflow: 1\npolicy: {allow_agent_promotion: true}\n"
		head  = "1111111111111111111111111111111111111111"
		base  = "2222222222222222222222222222222222222222"
		prURL = "https://github.com/acme/app/pull/9"
	)
	r := newOpsRepo(t, optIn, "autonomy: {remote: auto}\n")
	r.git(t, "remote", "add", "origin", "https://github.com/acme/app.git")
	t.Setenv("GH_TOKEN", "")
	t.Setenv("GITHUB_TOKEN", "")
	t.Setenv("PROMOTE_HEAD", head)
	t.Setenv("PROMOTE_BASE", base)
	t.Setenv("PROMOTE_POLICY", base64.StdEncoding.EncodeToString([]byte(optIn)))
	postLog := filepath.Join(t.TempDir(), "post.json")
	t.Setenv("PROMOTE_POST_LOG", postLog)
	r.fakeGH(t, `#!/bin/sh
if [ "$1" = --version ]; then echo "gh version 2.70.0"; exit 0; fi
if [ "$1 $2 $3 $4" != "api --hostname github.com --method" ]; then exit 99; fi
method="$5"
for last; do :; done
printf 'HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n'
case "$method $last" in
  "GET repos/acme/app/git/ref/heads/main")
    printf '{"ref":"refs/heads/main","object":{"type":"commit","sha":"%s"}}' "$PROMOTE_BASE" ;;
  "GET repos/acme/app/git/ref/heads/develop")
    printf '{"ref":"refs/heads/develop","object":{"type":"commit","sha":"%s"}}' "$PROMOTE_HEAD" ;;
  "GET repos/acme/app/contents/.agentflow/config.yml?ref=$PROMOTE_BASE")
    printf '{"encoding":"base64","content":"%s"}' "$PROMOTE_POLICY" ;;
  "GET repos/acme/app/pulls?base=main&head=acme%3Adevelop&state=open")
    printf '[]' ;;
  "POST repos/acme/app/pulls")
    cat >> "$PROMOTE_POST_LOG"
    printf '{"number":9,"html_url":"https://github.com/acme/app/pull/9","head":{"ref":"develop","sha":"%s"},"base":{"ref":"main","sha":"%s"}}' "$PROMOTE_HEAD" "$PROMOTE_BASE" ;;
  *) exit 99 ;;
esac
`)

	request := func() string {
		t.Helper()
		// Even a CLI runner that would answer yes must take the held path.
		_, env, err := r.cli(t, true, "promote", "--from", "develop", "--yes")
		var pending app.Pending
		if err != nil || json.Unmarshal(env.Out.Bytes(), &pending) != nil || pending.Status != "awaiting_approval" ||
			pending.Approval == nil || pending.ConfirmToken != "" || len(env.Tokens) != 0 ||
			!strings.Contains(env.Out.String(), head) || !strings.Contains(env.Out.String(), base) ||
			!strings.Contains(env.Out.String(), "agentflow promote --from") {
			t.Fatalf("agent request: %v, output %s", err, &env.Out)
		}
		return pending.Approval.OperationID
	}
	t.Run("checkout cannot opt in by itself", func(t *testing.T) {
		t.Setenv("PROMOTE_POLICY", base64.StdEncoding.EncodeToString([]byte("agentflow: 1\n")))
		_, _, err := r.cli(t, true, "promote", "--from", "develop", "--yes")
		if err == nil || !strings.Contains(err.Error(), "disabled on the remote") {
			t.Fatalf("unreviewed setting: %v", err)
		}
	})
	t.Run("suggest ceiling still holds", func(t *testing.T) {
		t.Setenv("PROMOTE_POLICY", base64.StdEncoding.EncodeToString([]byte("policy: {allow_agent_promotion: true, max_autonomy: {remote: suggest}}\n")))
		_, env, err := r.cli(t, true, "promote", "--from", "develop", "--yes")
		if err != nil || !strings.Contains(env.Out.String(), `"status": "suggest"`) {
			t.Fatalf("suggest ceiling: %v, output %s", err, &env.Out)
		}
	})
	t.Run("release merge bases only", func(t *testing.T) {
		_, _, err := r.cli(t, true, "promote", "--from", "main", "--to", "develop")
		if err == nil || !strings.Contains(err.Error(), "must target main or master") {
			t.Fatalf("invalid base: %v", err)
		}
	})

	t.Run("full refs cannot masquerade as protected branch names", func(t *testing.T) {
		_, _, err := r.cli(t, true, "promote", "--from", "refs/heads/develop")
		if err == nil || !strings.Contains(err.Error(), "invalid promotion branch") {
			t.Fatalf("full ref: %v", err)
		}
	})

	id := request()
	if _, _, err := r.cli(t, true, "promote", "--from", "develop", "--confirm-token", id); !errors.Is(err, policy.ErrNotApproved) {
		t.Fatalf("unapproved operation: %v", err)
	}
	t.Run("agent cannot approve even with yes on stdin", func(t *testing.T) {
		setTerminal(t, true)
		stdinText(t, "y\n")
		_, _, err := r.cli(t, true, "promote", "--from", "develop", "--approve", id, "--yes")
		if err == nil || !strings.Contains(err.Error(), "AI agent may not run it") {
			t.Fatalf("agent approval: %v", err)
		}
	})
	t.Run("approval needs a terminal", func(t *testing.T) {
		unsetAgentEnvironment(t)
		setTerminal(t, false)
		stdinText(t, "y\n")
		_, _, err := r.cli(t, true, "promote", "--from", "develop", "--approve", id)
		if err == nil || !strings.Contains(err.Error(), "asks you at a terminal") {
			t.Fatalf("piped approval: %v", err)
		}
	})
	t.Run("developer can decline even with yes flag", func(t *testing.T) {
		asPerson(t)
		stdinText(t, "n\n")
		_, env, err := r.cli(t, true, "promote", "--from", "develop", "--approve", id, "--yes")
		if err != nil || !strings.Contains(env.Out.String(), `"state": "cancelled"`) {
			t.Fatalf("decline: %v, output %s", err, &env.Out)
		}
	})
	if _, _, err := r.cli(t, true, "promote", "--from", "develop", "--confirm-token", id); !errors.Is(err, policy.ErrCancelled) {
		t.Fatalf("declined operation: %v", err)
	}
	id = request()
	t.Run("person reviews and approves", func(t *testing.T) {
		asPerson(t)
		stdinText(t, "y\n")
		_, env, err := r.cli(t, false, "promote", "--from", "develop", "--approve", id)
		if err != nil || !strings.Contains(env.Out.String(), `"state": "approved"`) ||
			!strings.Contains(env.Out.String(), head) || !strings.Contains(env.Out.String(), base) ||
			strings.Contains(env.Out.String(), "confirm_token") {
			t.Fatalf("human review: %v, output %s", err, &env.Out)
		}
	})
	t.Run("changed head invalidates replay", func(t *testing.T) {
		t.Setenv("PROMOTE_HEAD", strings.Repeat("3", 40))
		_, _, err := r.cli(t, false, "promote", "--from", "develop", "--confirm-token", id)
		if !errors.Is(err, policy.ErrChanged) {
			t.Fatalf("changed head: %v", err)
		}
	})
	if _, err := os.Stat(postLog); !os.IsNotExist(err) {
		t.Fatalf("request or review performed a write, stat error: %v", err)
	}
	_, env, err := r.cli(t, false, "promote", "--from", "develop", "--confirm-token", id)
	if err != nil || !strings.Contains(env.Out.String(), prURL) {
		t.Fatalf("resume: %v, output %s", err, &env.Out)
	}
	if _, _, err := r.cli(t, false, "promote", "--from", "develop", "--confirm-token", id); !errors.Is(err, policy.ErrConsumed) {
		t.Fatalf("replay: %v", err)
	}
	data, err := os.ReadFile(postLog)
	var post map[string]any
	parseErr := json.Unmarshal(data, &post)
	body, _ := post["body"].(string)
	if err != nil || parseErr != nil || post["head"] != "develop" || post["base"] != "main" ||
		post["title"] != "chore(release): promote develop to main" || post["draft"] != false ||
		!strings.Contains(body, "Merge with a merge commit") {
		t.Fatalf("exact POST: %v: %s", err, data)
	}
}
