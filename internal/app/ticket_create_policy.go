package app

import (
	"bytes"
	"context"
	"encoding/hex"
	"net/url"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"time"

	"gopkg.in/yaml.v3"

	"github.com/ryanhelms/agentflow/internal/config"
	"github.com/ryanhelms/agentflow/internal/gitx"
	"github.com/ryanhelms/agentflow/internal/policy"
	"github.com/ryanhelms/agentflow/internal/tasktemplate"
)

const repoConfigPath = ".agentflow/config.yml"

// AutoTicketCreateRepository is the only GitHub repository where
// policy.allow_auto_ticket_create has any effect: both the source repository
// and the issue destination must be this repository, as GitHub names it.
// Everywhere else issue creation asks for confirmation. Removing the
// restriction is the owner's decision; it lives only here.
const AutoTicketCreateRepository = "ryanhelms/agent-commander"

// reviewedTicketPolicy returns the repository settings for an automatic
// creation in destination, or nil when creation must ask as it does without
// policy.allow_auto_ticket_create. All of these must hold:
//
//   - the checkout's current file opts in, and the session still uses the
//     task settings that file gives;
//   - the code-hosting target is AutoTicketCreateRepository, established
//     through the GitHub API rather than git transport, and the file at the
//     current tip of its default branch opts in;
//   - the checkout's file differs from that tip only under policy, the task
//     template catalog is the same, and the checkout adds no provider
//     definitions, so a checkout-only edit cannot change the destination;
//   - destination is that same repository and the one the task settings name.
//
// The lower of the ceilings applies. It is resolved on every call, so a
// long-lived MCP session sees a local or remote revocation. It only reads.
func (a *App) reviewedTicketPolicy(ctx context.Context, destination string, used *tasktemplate.Template) *config.Repo {
	if !autoTicketCreate(a.Cfg) || a.Repo == nil {
		return nil
	}
	localRaw, err := os.ReadFile(filepath.Join(a.Repo.Dir, filepath.FromSlash(repoConfigPath)))
	if err != nil {
		return nil
	}
	local, found, err := config.LoadRepo(a.Repo.Dir)
	if err != nil || !found || local == nil || !local.Policy.AllowAutoTicketCreate {
		return nil
	}
	if local.Providers.TaskManagement.Provider != a.Cfg.Providers.TaskManagement.Provider ||
		!reflect.DeepEqual(local.Providers.TaskManagement.Settings, a.Cfg.Providers.TaskManagement.Settings) ||
		!reflect.DeepEqual(local.Providers.TaskTemplates, a.Cfg.Providers.TaskTemplates) {
		return nil
	}
	if defs, _ := filepath.Glob(filepath.Join(a.Repo.Dir, ".agentflow", "providers", "*")); len(defs) != 0 {
		return nil
	}
	repo, tip, ok := a.canonicalGitHubRepo(ctx)
	if !ok || !strings.EqualFold(destination, repo) && destination != "" {
		return nil
	}
	c, err := a.GitHub(ctx)
	if err != nil {
		return nil
	}
	reviewedRaw, _, err := c.File(ctx, repo, tip, repoConfigPath, "")
	if err != nil {
		return nil
	}
	reviewed, found, err := config.ParseRepoCore(reviewedRaw)
	if err != nil || !found || reviewed == nil || !reviewed.Policy.AllowAutoTicketCreate || !sameOutsidePolicy(localRaw, reviewedRaw) {
		return nil
	}
	if t := a.Cfg.Providers.TaskTemplates; t != nil && t.Catalog != "" {
		path, err := t.CatalogPath()
		if err != nil {
			return nil
		}
		localCatalog, err := os.ReadFile(filepath.Join(a.Repo.Dir, path))
		if err != nil {
			return nil
		}
		reviewedCatalog, _, err := c.File(ctx, repo, tip, filepath.ToSlash(path), "")
		if err != nil || !bytes.Equal(localCatalog, reviewedCatalog) {
			return nil
		}
		// The draft was resolved from the checkout earlier; the template it
		// applied must be the one the reviewed commit gives.
		if used != nil {
			catalog, err := tasktemplate.DecodeCatalog(bytes.NewReader(reviewedCatalog))
			if err != nil {
				return nil
			}
			pinned, err := catalog.Select(used.Ref)
			if err != nil || !reflect.DeepEqual(pinned, *used) {
				return nil
			}
		}
	} else if used != nil {
		return nil
	}
	if !a.configuredDestination(ctx, destination) {
		return nil
	}
	cfg := *a.Cfg
	cfg.Policy.MaxAutonomy.Actions = nil
	for _, r := range []*config.Repo{a.Cfg, local, reviewed} {
		limits := r.Policy
		cfg.Policy.MaxAutonomy.Remote = config.Min(cfg.Policy.MaxAutonomy.Remote, limits.MaxAutonomy.Remote)
		for action, level := range limits.MaxAutonomy.Actions {
			if cfg.Policy.MaxAutonomy.Actions == nil {
				cfg.Policy.MaxAutonomy.Actions = make(map[string]config.Level)
			}
			cfg.Policy.MaxAutonomy.Actions[action] = config.Min(cfg.Policy.MaxAutonomy.Actions[action], level)
		}
		if window := limits.MaxApprovalWindow; window != nil && (cfg.Policy.MaxApprovalWindow == nil || *window < *cfg.Policy.MaxApprovalWindow) {
			cfg.Policy.MaxApprovalWindow = window
		}
	}
	cfg.Policy.AllowAutoTicketCreate = true
	return &cfg
}

// canonicalGitHubRepo returns AutoTicketCreateRepository as GitHub names
// it, with the commit at the tip of its default branch; every reviewed file is
// read at that one commit. The code-hosting target remote, as written and as
// git rewrites it (url.*.insteadOf), must name a GitHub.com repository, and
// the GitHub API must report it as AutoTicketCreateRepository and not a fork.
// The comparison uses only what GitHub returns.
func (a *App) canonicalGitHubRepo(ctx context.Context) (string, string, bool) {
	remotes, err := a.githubRemotes(ctx)
	if err != nil || remotes.Target == nil {
		return "", "", false
	}
	name := remotes.Target.Name
	configured, err := a.Repo.Git(ctx, "config", "--get", "remote."+name+".url")
	if err != nil {
		return "", "", false
	}
	// A rewrite between transports for the same repository is fine; one that
	// points the remote at another repository or host is not.
	written, err := gitx.ParseRemoteURL(strings.TrimSpace(configured))
	if err != nil || !publicGitHubRemote(written) || !strings.EqualFold(written.Path, remotes.Target.URL.Path) {
		return "", "", false
	}
	c, err := a.GitHub(ctx)
	if err != nil {
		return "", "", false
	}
	var meta struct {
		FullName      string `json:"full_name"`
		DefaultBranch string `json:"default_branch"`
		Fork          bool   `json:"fork"`
	}
	if err := c.Do(ctx, "GET", "/repos/"+remotes.Target.URL.Path, nil, &meta); err != nil {
		return "", "", false
	}
	if meta.Fork || meta.DefaultBranch == "" || !strings.EqualFold(meta.FullName, AutoTicketCreateRepository) {
		return "", "", false
	}
	var tip struct {
		SHA string `json:"sha"`
	}
	if err := c.Do(ctx, "GET", "/repos/"+meta.FullName+"/commits/"+url.PathEscape(meta.DefaultBranch), nil, &tip); err != nil {
		return "", "", false
	}
	if len(tip.SHA) != 40 && len(tip.SHA) != 64 {
		return "", "", false
	}
	if _, err := hex.DecodeString(tip.SHA); err != nil {
		return "", "", false
	}
	return meta.FullName, tip.SHA, true
}

// sameOutsidePolicy reports whether two repository files configure the same
// settings apart from the policy section.
func sameOutsidePolicy(a, b []byte) bool {
	var left, right map[string]any
	if yaml.Unmarshal(a, &left) != nil || yaml.Unmarshal(b, &right) != nil {
		return false
	}
	delete(left, "policy")
	delete(right, "policy")
	return reflect.DeepEqual(left, right)
}

// configuredDestination reports whether the task settings name destination.
// An empty destination is the explain view, which has no specific target.
func (a *App) configuredDestination(ctx context.Context, destination string) bool {
	if destination == "" {
		return true
	}
	if a.Cfg.Providers.TaskManagement.Provider != "github-issues" {
		return false
	}
	repo, err := a.defaultIssueRepo(ctx)
	return err == nil && strings.EqualFold(repo, destination)
}

// ticketCreateGate checks an ordinary task creation in destination. Without
// a reviewed opt-in the confirmation stays mandatory.
func (a *App) ticketCreateGate(ctx context.Context, destination string, used *tasktemplate.Template, summary any, token string, bounds ...time.Time) (*Pending, error) {
	if destination == "" {
		return a.gate(policy.Remote, "ticket_create", summary, token, true, nil, bounds...)
	}
	gate := a.ticketGate(ctx, destination, used)
	if gate == nil {
		return a.gate(policy.Remote, "ticket_create", summary, token, true, nil, bounds...)
	}
	d, err := gate.CheckActionsUntil(policy.Remote, "ticket_create", nil, summary, token, false, false, earliestApprovalExpiry(bounds...))
	if err != nil {
		return nil, err
	}
	return PendingDecision(gate, d, summary, nil), nil
}

// ticketGate is the gate under the reviewed settings, or nil.
func (a *App) ticketGate(ctx context.Context, destination string, used *tasktemplate.Template) *policy.Gate {
	cfg := a.reviewedTicketPolicy(ctx, destination, used)
	if cfg == nil {
		return nil
	}
	user, err := config.LoadUser()
	if err != nil {
		return nil
	}
	return a.Gate.WithConfiguration(a.Repo.GitDir(ctx), user, cfg)
}
