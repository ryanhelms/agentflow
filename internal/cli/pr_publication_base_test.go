package cli

import (
	"testing"
)

// With worktree.base naming a branch other than the remote's default, the
// automatic PR publication exception does not apply: pr --prepare asks for
// confirmation even when both the default branch and the checkout opt in.
func TestPRPublicationAsksForANonDefaultBase(t *testing.T) {
	const optedIn = publicationPolicy + publicationOptIn
	const withBase = optedIn + "worktree:\n  base: develop\n"
	bare := publicationRepository(t, optedIn, withBase, publicationUser)
	publicationGit(t, "push", "--quiet", "origin", "main:develop")
	p := publicationCLI(t, "pr", "--prepare", "--title", publicationTitle, "--body", publicationBody)
	if p.Status != "needs_confirmation" {
		t.Fatalf("publication into develop: want needs_confirmation, got %+v", p)
	}
	summary, _ := p.Summary.(map[string]any)
	if summary["base"] != "develop" {
		t.Fatalf("base = %v, want develop", summary["base"])
	}
	if refs := publicationGit(t, "--git-dir="+bare, "for-each-ref", "--format=%(refname)"); refs != "refs/heads/develop\nrefs/heads/main" {
		t.Fatalf("publication preview changed remote refs: %s", refs)
	}
}
