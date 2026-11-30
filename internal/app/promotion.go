package app

import (
	"context"
	"errors"
	"fmt"
	"slices"
	"strings"
	"unicode"

	"github.com/ryanhelms/agentflow/internal/config"
	"github.com/ryanhelms/agentflow/internal/gh"
	"github.com/ryanhelms/agentflow/internal/policy"
)

// PromotionPlan is the exact release PR a developer reviews. GitHub identifies
// the branches by name, so the plan also binds both revisions at review time.
type PromotionPlan struct {
	Repository string `json:"repository"`
	PromoteResult
	HeadSHA string `json:"head_sha"`
	BaseSHA string `json:"base_sha"`
	Body    string `json:"body"`
}

type promotionReview struct {
	Approval policy.Approval `json:"approval"`
	Summary  PromotionPlan   `json:"summary"`
}

func (a *App) promotionPlan(ctx context.Context, res PromoteResult) (PromotionPlan, *gh.Client, *policy.Gate, error) {
	plan := PromotionPlan{PromoteResult: res, Body: promoteBody}
	local, _, err := config.LoadRepoCore(a.Repo.Dir)
	if err != nil {
		return plan, nil, nil, err
	}
	if !local.Policy.AllowAgentPromotion {
		return plan, nil, nil, errors.New("policy.allow_agent_promotion is disabled in this checkout")
	}
	if !slices.Contains(policy.ReleaseBranches, res.Base) {
		return plan, nil, nil, errors.New("agent promotion must target main or master, where only a person can merge")
	}
	for _, branch := range []string{res.Head, res.Base} {
		if strings.HasPrefix(branch, "refs/heads/") || strings.ContainsFunc(branch, func(r rune) bool {
			return unicode.IsControl(r) || unicode.In(r, unicode.Cf)
		}) {
			return plan, nil, nil, fmt.Errorf("invalid promotion branch %q", branch)
		}
		if _, err := a.Repo.Git(ctx, "check-ref-format", "refs/heads/"+branch); err != nil {
			return plan, nil, nil, fmt.Errorf("invalid promotion branch %q", branch)
		}
		if !policy.IsProtected(branch, local.Policy.ProtectedBranches) {
			return plan, nil, nil, fmt.Errorf("agent promotion branch %q is not protected in this checkout", branch)
		}
	}
	plan.Repository, err = a.GitHubRepo(ctx)
	if err != nil {
		return plan, nil, nil, err
	}
	client, err := a.GitHub(ctx)
	if err != nil {
		return plan, nil, nil, err
	}
	plan.BaseSHA, err = client.BranchSHA(ctx, plan.Repository, res.Base)
	if err != nil {
		return plan, nil, nil, err
	}
	// Trust only the current release revision served by GitHub. An agent's
	// changes to its worktree or integration branch cannot grant permission.
	raw, _, err := client.File(ctx, plan.Repository, plan.BaseSHA, ".agentflow/config.yml", "")
	if err != nil {
		return plan, nil, nil, fmt.Errorf("read promotion policy on %s: %w", res.Base, err)
	}
	reviewed, _, err := config.ParseRepoCore(raw)
	if err != nil {
		return plan, nil, nil, fmt.Errorf("read promotion policy on %s: %w", res.Base, err)
	}
	if !reviewed.Policy.AllowAgentPromotion {
		return plan, nil, nil, fmt.Errorf("policy.allow_agent_promotion is disabled on the remote %s branch", res.Base)
	}
	for _, branch := range []string{res.Head, res.Base} {
		if !policy.IsProtected(branch, reviewed.Policy.ProtectedBranches) {
			return plan, nil, nil, fmt.Errorf("agent promotion branch %q is not protected by the remote release policy", branch)
		}
	}
	plan.HeadSHA, err = client.BranchSHA(ctx, plan.Repository, res.Head)
	if err != nil {
		return plan, nil, nil, err
	}
	local.Policy.MaxAutonomy.Remote = config.Min(local.Policy.MaxAutonomy.Remote, reviewed.Policy.MaxAutonomy.Remote)
	if level := reviewed.Policy.MaxAutonomy.Actions["promote"]; level != "" {
		if local.Policy.MaxAutonomy.Actions == nil {
			local.Policy.MaxAutonomy.Actions = make(map[string]config.Level)
		}
		caps := local.Policy.MaxAutonomy.Actions
		caps["promote"] = config.Min(caps["promote"], level)
	}
	if window := reviewed.Policy.MaxApprovalWindow; window != nil && (local.Policy.MaxApprovalWindow == nil || *window < *local.Policy.MaxApprovalWindow) {
		local.Policy.MaxApprovalWindow = window
	}
	return plan, client, a.Gate.WithConfiguration(a.Repo.GitDir(ctx), a.User, local), nil
}

func (a *App) agentPromotion(ctx context.Context, res PromoteResult, id string) (any, error) {
	plan, client, gate, err := a.promotionPlan(ctx, res)
	if err != nil {
		return nil, err
	}
	existing, err := client.PRForBranches(ctx, plan.Repository, plan.Head, plan.Base)
	if err != nil {
		return nil, err
	}
	if existing != nil {
		res.URL, res.Exists = existing.HTMLURL, true
		return res, nil
	}
	d, err := gate.CheckPromotion(plan, id)
	if err != nil {
		return nil, err
	}
	if p := PendingDecision(gate, d, plan, nil); p != nil {
		if p.Approval != nil {
			command := "agentflow promote --from " + shellQuote(plan.Head) + " --to " + shellQuote(plan.Base)
			flag := " --approve "
			if p.Approval.State == "approved" {
				flag = " --confirm-token "
			}
			p.Commands = []string{command + flag + shellQuote(p.Approval.OperationID)}
		}
		return p, nil
	}
	if err := plan.recheck(ctx, client); err != nil {
		return nil, err
	}
	pr, err := client.CreatePR(ctx, plan.Repository, plan.Title, plan.Body, plan.Head, plan.Base, false)
	if err == nil && (pr.HTMLURL == "" || pr.Head.Ref != plan.Head || pr.Head.SHA != plan.HeadSHA || pr.Base.Ref != plan.Base || pr.Base.SHA != plan.BaseSHA) {
		err = fmt.Errorf("github returned a pull request with an unverified revision (%q); review it before merging", pr.HTMLURL)
	}
	a.audit(policy.Remote, "promote", plan, err)
	if err != nil {
		return nil, err
	}
	res.URL = pr.HTMLURL
	return res, nil
}

// GitHub creates the PR from mutable branch names. Check both refs immediately
// before the request and verify the revisions in its response.
func (p PromotionPlan) recheck(ctx context.Context, cli *gh.Client) error {
	for _, ref := range []struct{ branch, sha string }{{p.Head, p.HeadSHA}, {p.Base, p.BaseSHA}} {
		sha, err := cli.BranchSHA(ctx, p.Repository, ref.branch)
		if err != nil {
			return err
		}
		if sha != ref.sha {
			return fmt.Errorf("promotion branch %q changed; request a new approval", ref.branch)
		}
	}
	return nil
}

// ReviewAgentPromotion checks a standing request or records the decision made
// by the developer after the CLI showed that exact plan.
func (a *App) ReviewAgentPromotion(ctx context.Context, from, to, id, decision string) (any, error) {
	if name := AgentEnvironment(); name != "" {
		return nil, fmt.Errorf("promotion review requires a developer terminal (%s is set)", name)
	}
	res, err := a.promotionResult(ctx, from, to, false)
	if err != nil {
		return nil, err
	}
	plan, _, gate, err := a.promotionPlan(ctx, res)
	if err != nil {
		return nil, err
	}
	review, err := gate.ReviewPromotion(id, plan, decision)
	if err != nil {
		return nil, err
	}
	return promotionReview{Approval: review, Summary: plan}, nil
}
