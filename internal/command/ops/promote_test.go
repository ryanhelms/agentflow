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
	"github.com/ryanhelms/agentflow/internal/gh"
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
	t.Setenv("PROMOTE_HEAD_POLICY", base64.StdEncoding.EncodeToString([]byte(optIn)))
	t.Setenv("PROMOTE_BASE_CONFIG", "present")
	postLog := filepath.Join(t.TempDir(), "post.json")
	t.Setenv("PROMOTE_POST_LOG", postLog)
	r.fakeGH(t, `#!/bin/sh
if [ "$1" = --version ]; then echo "gh version 2.70.0"; exit 0; fi
if [ "$1 $2 $3 $4" != "api --hostname github.com --method" ]; then exit 99; fi
method="$5"
for last; do :; done
case "$method $last" in
  "GET repos/acme/app/contents/.agentflow/config.yml?ref=$PROMOTE_BASE")
    case "$PROMOTE_BASE_CONFIG" in
      missing|hidden|truncated) printf 'HTTP/1.1 404 Not Found\r\n\r\n{}'; exit 1 ;;
      forbidden) printf 'HTTP/1.1 403 Forbidden\r\n\r\n{}'; exit 1 ;;
    esac ;;
esac
printf 'HTTP/1.1 200 OK\r\nContent-Type: application/json\r\n\r\n'
case "$method $last" in
  "GET repos/acme/app/git/ref/heads/main")
    printf '{"ref":"refs/heads/main","object":{"type":"commit","sha":"%s"}}' "$PROMOTE_BASE" ;;
  "GET repos/acme/app/git/ref/heads/develop")
    printf '{"ref":"refs/heads/develop","object":{"type":"commit","sha":"%s"}}' "$PROMOTE_HEAD" ;;
  "GET repos/acme/app/contents/.agentflow/config.yml?ref=$PROMOTE_BASE")
    printf '{"encoding":"base64","content":"%s"}' "$PROMOTE_POLICY" ;;
  "GET repos/acme/app/contents/.agentflow/config.yml?ref=$PROMOTE_HEAD")
    printf '{"encoding":"base64","content":"%s"}' "$PROMOTE_HEAD_POLICY" ;;
  "GET repos/acme/app/git/commits/$PROMOTE_BASE")
    printf '{"sha":"%s","tree":{"sha":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"}}' "$PROMOTE_BASE" ;;
  "GET repos/acme/app/git/trees/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa")
    if [ "$PROMOTE_BASE_CONFIG" = hidden ]; then
      printf '{"sha":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","truncated":false,"tree":[{"path":".agentflow","type":"tree","sha":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"}]}'
    elif [ "$PROMOTE_BASE_CONFIG" = truncated ]; then
      printf '{"sha":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","truncated":true,"tree":[]}'
    else
      printf '{"sha":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","truncated":false,"tree":[]}'
    fi ;;
  "GET repos/acme/app/git/trees/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb")
    printf '{"sha":"bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","truncated":false,"tree":[{"path":"config.yml","type":"blob"}]}' ;;
  "GET repos/acme/app/pulls?base=main&head=acme%3Adevelop&state=open")
    printf '[]' ;;
  "POST repos/acme/app/pulls")
    cat >> "$PROMOTE_POST_LOG"
    printf '{"number":9,"html_url":"https://github.com/acme/app/pull/9","head":{"ref":"develop","sha":"%s"},"base":{"ref":"main","sha":"%s"}}' "$PROMOTE_HEAD" "$PROMOTE_BASE" ;;
  *) exit 99 ;;
esac
`)

	request := func(t *testing.T, bootstrap bool) string {
		t.Helper()
		// Even a CLI runner that would answer yes must take the held path.
		_, env, err := r.cli(t, true, "promote", "--from", "develop", "--yes")
		var pending app.Pending
		if err != nil || json.Unmarshal(env.Out.Bytes(), &pending) != nil || pending.Status != "awaiting_approval" ||
			pending.Approval == nil || pending.ConfirmToken != "" || len(env.Tokens) != 0 ||
			!strings.Contains(env.Out.String(), head) || !strings.Contains(env.Out.String(), base) ||
			!strings.Contains(env.Out.String(), "agentflow promote --from") ||
			strings.Contains(env.Out.String(), `"bootstrap": true`) != bootstrap ||
			strings.Contains(env.Out.String(), " --bootstrap") != bootstrap {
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

	id := request(t, false)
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
	id = request(t, false)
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

	t.Run("bootstrapping requires authorization for one exact request", func(t *testing.T) {
		t.Setenv("PROMOTE_BASE_CONFIG", "missing")
		bootstrapLog := filepath.Join(t.TempDir(), "bootstrap.json")
		t.Setenv("PROMOTE_POST_LOG", bootstrapLog)
		id := request(t, true)
		args := []string{"promote", "--from", "develop", "--approve", id}
		t.Run("ordinary approval cannot authorize bootstrap", func(t *testing.T) {
			asPerson(t)
			_, _, err := r.cli(t, false, args...)
			if err == nil || !strings.Contains(err.Error(), "review this request with --bootstrap") {
				t.Fatalf("ordinary approval: %v", err)
			}
		})
		t.Run("agent cannot supply the bootstrap phrase", func(t *testing.T) {
			setTerminal(t, true)
			t.Setenv("AGENTFLOW_ALLOW_PROMOTE", "1")
			stdinText(t, "bootstrap "+id+"\n")
			_, _, err := r.cli(t, true, append(args, "--bootstrap", "--yes")...)
			if err == nil || !strings.Contains(err.Error(), "AI agent may not run it") {
				t.Fatalf("agent approval: %v", err)
			}
		})
		t.Run("the bootstrap phrase cannot be piped", func(t *testing.T) {
			unsetAgentEnvironment(t)
			setTerminal(t, false)
			stdinText(t, "bootstrap "+id+"\n")
			_, _, err := r.cli(t, true, append(args, "--bootstrap")...)
			if err == nil || !strings.Contains(err.Error(), "asks you at a terminal") {
				t.Fatalf("piped approval: %v", err)
			}
		})
		t.Run("a bare y is insufficient even in a terminal", func(t *testing.T) {
			asPerson(t)
			stdinText(t, "y\n")
			_, env, err := r.cli(t, true, append(args, "--bootstrap", "--yes")...)
			if err != nil || !strings.Contains(env.Out.String(), `"state": "cancelled"`) {
				t.Fatalf("bare y: %v, output %s", err, &env.Out)
			}
		})
		id = request(t, true)
		t.Run("developer authorizes the exact bootstrap", func(t *testing.T) {
			asPerson(t)
			stdinText(t, "bootstrap "+id+"\n")
			_, env, err := r.cli(t, false, "promote", "--from", "develop", "--approve", id, "--bootstrap")
			if err != nil || !strings.Contains(env.Out.String(), `"state": "approved"`) ||
				!strings.Contains(env.Out.String(), `"repository": "acme/app"`) ||
				!strings.Contains(env.Out.String(), head) || !strings.Contains(env.Out.String(), base) {
				t.Fatalf("bootstrap approval: %v, output %s", err, &env.Out)
			}
		})
		t.Run("changed release base makes approval stale", func(t *testing.T) {
			t.Setenv("PROMOTE_BASE", strings.Repeat("3", 40))
			_, _, err := r.cli(t, false, "promote", "--from", "develop", "--confirm-token", id)
			if !errors.Is(err, policy.ErrChanged) {
				t.Fatalf("changed bootstrap base: %v", err)
			}
		})
		t.Run("changed integration head makes approval stale", func(t *testing.T) {
			t.Setenv("PROMOTE_HEAD", strings.Repeat("4", 40))
			_, _, err := r.cli(t, false, "promote", "--from", "develop", "--confirm-token", id)
			if !errors.Is(err, policy.ErrChanged) {
				t.Fatalf("changed bootstrap head: %v", err)
			}
		})
		if _, err := os.Stat(bootstrapLog); !os.IsNotExist(err) {
			t.Fatalf("bootstrap request or review performed a write: %v", err)
		}
		_, env, err := r.cli(t, false, "promote", "--from", "develop", "--confirm-token", id)
		if err != nil || !strings.Contains(env.Out.String(), prURL) {
			t.Fatalf("resume bootstrap: %v, output %s", err, &env.Out)
		}
		if _, _, err := r.cli(t, false, "promote", "--from", "develop", "--confirm-token", id); !errors.Is(err, policy.ErrConsumed) {
			t.Fatalf("replay bootstrap: %v", err)
		}
	})
	t.Run("bootstrap refuses a checkout-only opt-in", func(t *testing.T) {
		t.Setenv("PROMOTE_BASE_CONFIG", "missing")
		t.Setenv("PROMOTE_HEAD_POLICY", base64.StdEncoding.EncodeToString([]byte("agentflow: 1\n")))
		_, _, err := r.cli(t, true, "promote", "--from", "develop", "--yes")
		if err == nil || !strings.Contains(err.Error(), "disabled on the remote develop branch") {
			t.Fatalf("missing remote integration opt-in: %v", err)
		}
	})
	t.Run("bootstrap refuses an explicit release opt-out", func(t *testing.T) {
		t.Setenv("PROMOTE_POLICY", base64.StdEncoding.EncodeToString([]byte("policy: {allow_agent_promotion: false}\n")))
		_, _, err := r.cli(t, true, "promote", "--from", "develop", "--yes")
		if err == nil || !strings.Contains(err.Error(), "disabled on the remote main branch") {
			t.Fatalf("explicitly disabled: %v", err)
		}
	})
	t.Run("bootstrap refuses a contents 404 for an existing config", func(t *testing.T) {
		t.Setenv("PROMOTE_BASE_CONFIG", "hidden")
		_, _, err := r.cli(t, true, "promote", "--from", "develop", "--yes")
		if err == nil || !strings.Contains(err.Error(), "exists on the remote main branch") {
			t.Fatalf("unreadable config: %v", err)
		}
	})
	t.Run("bootstrap refuses an incomplete release tree", func(t *testing.T) {
		t.Setenv("PROMOTE_BASE_CONFIG", "truncated")
		_, _, err := r.cli(t, true, "promote", "--from", "develop", "--yes")
		if err == nil || !strings.Contains(err.Error(), "did not return the complete commit tree") {
			t.Fatalf("incomplete tree: %v", err)
		}
	})
	t.Run("bootstrap refuses a release-config permission error", func(t *testing.T) {
		t.Setenv("PROMOTE_BASE_CONFIG", "forbidden")
		_, _, err := r.cli(t, true, "promote", "--from", "develop", "--yes")
		if !errors.Is(err, gh.ErrPermission) {
			t.Fatalf("permission error: %v", err)
		}
	})
}
