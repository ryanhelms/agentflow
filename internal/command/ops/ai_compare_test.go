package ops_test

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/ryanhelms/agentflow/internal/aicompare"
	"github.com/ryanhelms/agentflow/internal/aisession"
	"github.com/ryanhelms/agentflow/internal/app"
	"github.com/ryanhelms/agentflow/internal/command"
	"github.com/ryanhelms/agentflow/internal/command/commandtest"
	"github.com/ryanhelms/agentflow/internal/gitx"
)

// runCompareCLI dispatches args as the CLI does.
func runCompareCLI(t *testing.T, f *fixture, args ...string) error {
	t.Helper()
	dispatch, rest, ok := command.Default.Dispatch(args)
	if !ok {
		t.Fatalf("agentflow %v is not a registered command", args)
	}
	_, inv := recording()
	return dispatch(t.Context(), &commandtest.Env{App: f.app}, inv, rest)
}

// compareGit runs plain git in the test's temporary repository in place of
// the gitx safe commands (lane 9.1's).
type compareGit struct{ adds []gitx.SafeAdd }

func plainGit(ctx context.Context, dir string, args ...string) (string, error) {
	cmd := exec.CommandContext(ctx, "git", append([]string{"-C", dir}, args...)...)
	out, err := cmd.CombinedOutput()
	if err != nil {
		return "", fmt.Errorf("git %v: %w: %s", args, err, out)
	}
	return string(out), nil
}

func (g *compareGit) PlanSafeAdd(_ context.Context, a gitx.SafeAdd) (gitx.SafePlan, error) {
	return gitx.SafePlan{Git: "git", Argv: []string{"git", "worktree", "add", "-b", a.Branch, a.Path, a.Start}}, nil
}

func (g *compareGit) ApplySafeAdd(ctx context.Context, a gitx.SafeAdd, _ gitx.SafePlan) error {
	g.adds = append(g.adds, a)
	if err := os.MkdirAll(filepath.Dir(a.Path), 0o700); err != nil {
		return err
	}
	_, err := plainGit(ctx, a.Checkout, "worktree", "add", "-q", "-b", a.Branch, a.Path, a.Start)
	return err
}

func (g *compareGit) PlanSafeRemove(context.Context, string, string, string) (gitx.SafePlan, gitx.Loss, error) {
	return gitx.SafePlan{}, gitx.Loss{}, errors.New("compareGit: no removal in these tests")
}

func (g *compareGit) ApplySafeRemove(context.Context, string, string, string, gitx.SafePlan) error {
	return errors.New("compareGit: no removal in these tests")
}

func (g *compareGit) SafeGit(ctx context.Context, dir string, args ...string) (string, error) {
	return plainGit(ctx, dir, args...)
}

func (g *compareGit) PrivateDiff(context.Context, string, string, []string) (string, []string, error) {
	return "", nil, aicompare.ErrPrivateDiff
}

func compareFixture(t *testing.T) (*fixture, *compareGit) {
	t.Helper()
	f := newFixture(t)
	resetFake(t)
	g := &compareGit{}
	old := app.AICompareGit
	app.AICompareGit = g
	t.Cleanup(func() { app.AICompareGit = old })
	root := filepath.Join(t.TempDir(), "worktrees")
	cfg := "autonomy: {local: auto, remote: auto}\nworktree:\n  root: " + root + "\nai:\n  compare:\n    test_command: make check\n"
	if err := os.WriteFile(filepath.Join(f.app.Home, "config.yml"), []byte(cfg), 0o600); err != nil {
		t.Fatal(err)
	}
	return f, g
}

// agentflow_ai_compare names no path, test command or requester.
func TestAICompareToolInputs(t *testing.T) {
	f := newFixture(t)
	for tool, want := range map[string][]string{
		"agentflow_ai_compare":        {"confirm_token", "dry_run", "harnesses", "prompt"},
		"agentflow_ai_compare_status": {"compare"},
	} {
		_, spec := aiTool(t, f.app, tool)
		raw, _ := json.Marshal(spec.InputSchema)
		var schema struct {
			Properties map[string]json.RawMessage `json:"properties"`
		}
		if err := json.Unmarshal(raw, &schema); err != nil {
			t.Fatal(err)
		}
		var got []string
		for k := range schema.Properties {
			got = append(got, k)
		}
		slices.Sort(got)
		if !slices.Equal(got, want) {
			t.Errorf("%s inputs %v, want %v", tool, got, want)
		}
	}
	if _, ok := command.Default.Tool("agentflow_ai_compare_test"); ok {
		t.Error("ai compare test has a tool: only a person runs tests")
	}
}

// An agent's compare always asks first, even under autonomy auto; its
// dry run writes nothing; the applied token starts the runs and runs no
// test; a failed group start keeps the worktrees it created.
func TestAICompareAlwaysAsksAndRunsNoTest(t *testing.T) {
	f, g := compareFixture(t)
	a, err := app.Open(t.Context(), f.dir, "claude")
	if err != nil {
		t.Fatal(err)
	}
	cs, _ := aiTool(t, a, "agentflow_ai_compare")
	args := map[string]any{"harnesses": []string{"editor", "editor2"}, "prompt": "Add a greeting"}
	dry := map[string]any{"harnesses": args["harnesses"], "prompt": args["prompt"], "dry_run": true}
	text, isErr := callText(t, cs, "agentflow_ai_compare", dry)
	var plan aicompare.Plan
	if isErr || json.Unmarshal([]byte(text), &plan) != nil || plan.Tests != aicompare.TestsNeedsPerson || len(plan.Runs) != 2 {
		t.Fatalf("dry run: %s", text)
	}
	text, isErr = callText(t, cs, "agentflow_ai_compare", args)
	if isErr || !strings.Contains(text, "needs_confirmation") {
		t.Fatalf("first call: %s", text)
	}
	if len(g.adds) != 0 {
		t.Fatal("a worktree was added before the confirmation")
	}
	if _, err := os.Stat(aicompare.Dir(a.Home, plan.Compare)); !os.IsNotExist(err) {
		t.Fatalf("a record was written before the confirmation: %v", err)
	}
	var pending struct {
		Token string `json:"confirm_token"`
	}
	if err := json.Unmarshal([]byte(text), &pending); err != nil {
		t.Fatal(err)
	}
	args["confirm_token"] = pending.Token
	text, _ = callText(t, cs, "agentflow_ai_compare", args)
	// The ops fake starts no group (StartGroup is lane 9.1's): the compare
	// fails with launch and keeps both worktrees.
	if len(g.adds) != 2 || !strings.Contains(text, "StartGroup") {
		t.Fatalf("confirmed call: %s (adds %d)", text, len(g.adds))
	}
	c, err := aicompare.Load(a.Home, plan.Compare)
	if err != nil || c.State != aicompare.StateFailed || c.Code != aisession.CodeLaunch || c.StartedBy.Kind != aisession.RequesterAgent {
		t.Fatalf("record %+v %v", c, err)
	}
	for _, r := range c.Runs {
		if _, err := os.Stat(r.Worktree); err != nil || r.Test != nil {
			t.Errorf("run %+v: %v", r, err)
		}
	}
}

// ai compare test refuses an agent environment and a missing terminal,
// whatever --yes says, and its Run refuses without the person's yes.
func TestAICompareTestPersonOnly(t *testing.T) {
	f, _ := compareFixture(t)
	id := "aic_0123456789abcdef"
	t.Setenv("CLAUDECODE", "1")
	if err := runCompareCLI(t, f, "ai", "compare", "test", id, "--yes"); err == nil || !strings.Contains(err.Error(), "AI agent") {
		t.Errorf("agent environment: %v", err)
	}
	t.Setenv("CLAUDECODE", "")
	if err := runCompareCLI(t, f, "ai", "compare", "test", id, "--yes"); err == nil || !strings.Contains(err.Error(), "terminal") {
		t.Errorf("no terminal: %v", err)
	}
	c, ok := command.Default.Lookup("ai.compare.test")
	if !ok || c.Meta().Tool != "" || c.Meta().Gate != command.GateNone {
		t.Fatalf("ai.compare.test meta %+v", c.Meta())
	}
}
