package aicompare

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/ryanhelms/agentflow/internal/aisession"
	"github.com/ryanhelms/agentflow/internal/gitx"
)

// Start plans again (the confirmed summary must still hold: the command
// layer's token binds it), then, under the compare lock: writes
// compare.json (creating), adds each run's worktree with gitx.ApplySafeAdd
// at Base, and starts every run's session, detached, with one
// Manager.StartGroup: all start or none does. A failed worktree or start
// sets the compare failed, starts nothing more and keeps what it created:
// nothing here removes a worktree.
func Start(ctx context.Context, d Deps, r Request) (Compare, error) {
	p, err := d.plan(ctx, r)
	if err != nil {
		return Compare{}, err
	}
	req, _ := aisession.RequesterFrom(ctx)
	c := Compare{ID: p.id, Common: p.common, Base: p.plan.Base, State: StateCreating, StartedBy: req, CreatedAt: d.now()}
	for _, run := range p.runs {
		c.Runs = append(c.Runs, Run{Harness: run.harness, HarnessName: run.name, Worktree: run.add.Path, Branch: run.add.Branch, Files: []string{}})
	}
	var out Compare
	var startErr error
	err = withLock(d.Home, func() error {
		// R7: never reuse, overwrite or reset a compare.
		if exists(d.Home, c.ID) {
			return refuse(aisession.RefuseCompareExists, "This compare ("+string(c.ID)+") already exists.", "See it with agentflow ai compare status "+string(c.ID)+".")
		}
		if err := ensureDir(Dir(d.Home, c.ID)); err != nil {
			return err
		}
		o, _ := json.Marshal(origin{From: p.top, Branch: p.branch})
		if err := writeFile(originPath(d.Home, c.ID), o); err != nil {
			return err
		}
		if err := save(d.Home, c); err != nil {
			return err
		}
		d.emit(ctx, c, c.State)
		fail := func(err error) error {
			c.State, c.Code = StateFailed, failCode(err)
			t := d.now()
			c.EndedAt = &t
			if serr := save(d.Home, c); serr != nil {
				return errors.Join(err, serr)
			}
			d.emit(ctx, c, c.State)
			startErr = err
			out = c
			return nil
		}
		g := d.git()
		for _, run := range p.runs {
			if err := g.ApplySafeAdd(ctx, run.add, run.git); err != nil {
				return fail(err)
			}
		}
		reqs := make([]aisession.StartRequest, len(p.runs))
		for i, run := range p.runs {
			reqs[i] = startRequest(c.ID, run.harness, r.Prompt, run.add.Path, p.from)
		}
		ss, err := d.Manager.StartGroup(ctx, reqs)
		if err == nil && len(ss) != len(reqs) {
			err = errors.New("aicompare: the session group started a different number of sessions")
		}
		if err != nil {
			return fail(err)
		}
		for i, s := range ss {
			c.Runs[i].Session = s.ID
			if s.HarnessName != "" {
				c.Runs[i].HarnessName = aisession.SanitizeLine(s.HarnessName, 64)
			}
		}
		c.State = StateRunning
		if err := save(d.Home, c); err != nil {
			return err
		}
		d.emit(ctx, c, c.State)
		out = c
		return nil
	})
	if err != nil {
		return Compare{}, err
	}
	return out, startErr
}

// failCode is the code a failed start records: the refusal's, else launch.
func failCode(err error) string {
	var ar *aisession.Refusal
	var gr *gitx.SafeRefusal
	switch {
	case errors.As(err, &ar):
		return ar.Code
	case errors.As(err, &gr):
		return gr.Code
	}
	return aisession.CodeLaunch
}
