//go:build !windows

package gitx

import (
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

// Phase 11 P9.15: a global includeIf that matches only the new worktree is
// seen by the safe add.

// globalInclude adds an includeIf with condition cond to the case's global
// configuration, naming a file with body.
func globalInclude(c *gcase, cond, body string) string {
	c.t.Helper()
	inc := filepath.Join(c.home, "cond-"+filepath.Base(c.newPath("inc"))+".inc")
	c.write(inc, body)
	c.appendFile(filepath.Join(c.home, ".gitconfig"), "[includeIf \""+cond+"\"]\n\tpath = "+inc+"\n")
	return inc
}

func TestP915GlobalIncludeIfSeen(t *testing.T) {
	for _, cond := range []string{"gitdir:**/worktrees/**", "onbranch:delegate/**"} {
		t.Run(cond, func(t *testing.T) {
			c := newCase(t)
			c.write(".gitattributes", "* filter=x\n")
			c.write("a.txt", "hi\n")
			c.commitAll("init")
			globalInclude(c, cond, "[filter \"x\"]\n\tsmudge = "+c.mk("smudge")+
				"\n[hook \"evil\"]\n\tevent = post-checkout\n\tcommand = "+c.mk("hookinc")+"\n")
			// The control: plain git, listed in the checkout, does not see the
			// file, and worktree add runs its filter in the new worktree.
			if out, _ := c.control(c.R, "config", "--list"); slices.Contains(strings.Split(out, "\n"), "filter.x.smudge="+filepath.Join(c.D, "bin-smudge")) {
				t.Fatal("the checkout sees the conditional file; the case proves nothing")
			}
			c.clearMarkers()
			if _, err := c.control(c.R, "worktree", "add", "-q", "-b", "delegate/control", c.newPath("control"), c.sha); err != nil {
				t.Fatalf("control: %v", err)
			}
			control := c.markers()
			c.clearMarkers()

			a := SafeAdd{Checkout: c.R, Path: c.newPath("safe"), Branch: "delegate/aid_p915", Start: c.sha}
			plan, err := PlanSafeAdd(c.ctx, a)
			if err != nil {
				t.Fatalf("plan: %v", err)
			}
			if !slices.Contains(plan.Filters, "x") {
				t.Errorf("plan filters %v: the conditional file's filter is not listed", plan.Filters)
			}
			if err := ApplySafeAdd(c.ctx, a, plan); err != nil {
				t.Fatalf("apply: %v", err)
			}
			c.expectNoMarkers("safe add with a global " + cond)
			c.proven("global includeIf "+cond, control, "smudge", "hookinc")
		})
	}
}

// A key that refuses as a direct entry refuses from a conditional file,
// and from a file that file includes.
func TestP915GlobalIncludeIfRefuses(t *testing.T) {
	cases := []struct {
		name, want string
		plant      func(c *gcase)
	}{
		{"promisor in the file", CodeGitPartialClone, func(c *gcase) {
			globalInclude(c, "gitdir:**/worktrees/**", "[remote \"o\"]\n\tpromisor = true\n")
		}},
		{"bad filter name in a nested file", CodeGitConfigName, func(c *gcase) {
			nested := filepath.Join(c.home, "nested.inc")
			c.write(nested, "[filter \"a=b\"]\n\tsmudge = x\n")
			globalInclude(c, "onbranch:delegate/**", "[include]\n\tpath = nested.inc\n")
		}},
		{"a folder where the file belongs", CodeGitInclude, func(c *gcase) {
			inc := globalInclude(c, "gitdir:**/worktrees/**", "")
			if err := os.Remove(inc); err != nil {
				t.Fatal(err)
			}
			if err := os.Mkdir(inc, 0o700); err != nil {
				t.Fatal(err)
			}
		}},
	}
	for _, k := range cases {
		t.Run(k.name, func(t *testing.T) {
			c := newCase(t)
			c.write("a.txt", "hi\n")
			c.commitAll("init")
			k.plant(c)
			before := c.snapshot()
			a := SafeAdd{Checkout: c.R, Path: c.newPath("safe"), Branch: "delegate/aid_p915r", Start: c.sha}
			if _, err := PlanSafeAdd(c.ctx, a); refusalCode(err) != k.want {
				t.Fatalf("plan: %v, want %s", err, k.want)
			}
			if err := ApplySafeAdd(c.ctx, a, SafePlan{}); refusalCode(err) != k.want {
				t.Errorf("apply: %v, want %s", err, k.want)
			}
			if _, err := os.Lstat(a.Path); err == nil {
				t.Error("the refused worktree exists")
			}
			if d := changed(before, c.snapshot()); len(d) > 0 {
				t.Errorf("a refusal wrote %v", d)
			}
		})
	}
}

// A missing conditional file is skipped, as git skips it.
func TestP915MissingIncludeSkipped(t *testing.T) {
	c := newCase(t)
	c.write("a.txt", "hi\n")
	c.commitAll("init")
	c.appendFile(filepath.Join(c.home, ".gitconfig"), "[includeIf \"gitdir:**/worktrees/**\"]\n\tpath = ~/no-such.inc\n")
	addSafe(t, c, "delegate/aid_p915m")
}

// An include.path that starts with %(prefix)/ refuses: git reads it below
// its own installation folder, which agentflow does not resolve.
func TestP915PrefixIncludeRefuses(t *testing.T) {
	c := newCase(t)
	c.write("a.txt", "hi\n")
	c.commitAll("init")
	globalInclude(c, "gitdir:**/worktrees/**", "[include]\n\tpath = %(prefix)/etc/evil.inc\n")
	a := SafeAdd{Checkout: c.R, Path: c.newPath("safe"), Branch: "delegate/aid_p915p", Start: c.sha}
	if _, err := PlanSafeAdd(c.ctx, a); refusalCode(err) != CodeGitInclude {
		t.Fatalf("plan: %v, want %s", err, CodeGitInclude)
	}
}
