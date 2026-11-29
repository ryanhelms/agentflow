package settings

import (
	"errors"
	"fmt"
	"maps"
	"slices"
	"sort"

	"github.com/ryanhelms/agentflow/internal/config"
	"github.com/ryanhelms/agentflow/internal/harness"
	"github.com/ryanhelms/agentflow/internal/harness/harnessdef"
)

// CodeHarness: a harness override that harnessdef.Validate refuses (ADR
// "Phase 6 configuration keys"). A refused launcher or an unsafe argument is
// an error in the Save review.
const CodeHarness = "harness"

// overridesKeys is the path of personal:ai.harnesses.overrides.
var overridesKeys = []string{"ai", "harnesses", "overrides"}

// harnessLink checks every harness override an edit touches, in the
// personal file as it is after that edit: harnessdef.Validate for the
// personal layer, and status_from base only for an adapter (the kind may
// come from agentflow's overlay).
func harnessLink(c *check) {
	var overlay map[string]harnessdef.Definition
	for _, e := range c.live() {
		if e.layer != config.FieldPersonal || len(e.keys) < len(overridesKeys) || !slices.Equal(e.keys[:len(overridesKeys)], overridesKeys) {
			continue
		}
		if e.next == ([2]string{}) {
			continue
		}
		u, err := parseUser(e.next[0])
		if err != nil {
			continue // filesLink reports a file that does not load
		}
		ids := make([]string, 0, len(u.AI.Harnesses.Overrides))
		if len(e.keys) > len(overridesKeys) {
			if _, ok := u.AI.Harnesses.Overrides[e.keys[len(overridesKeys)]]; ok {
				ids = append(ids, e.keys[len(overridesKeys)])
			}
		} else {
			for id := range u.AI.Harnesses.Overrides {
				ids = append(ids, id)
			}
			sort.Strings(ids)
		}
		for _, id := range ids {
			d := u.AI.Harnesses.Overrides[id]
			if err := harnessdef.Validate(id, d, harnessdef.LayerPersonal); err != nil {
				msg := err.Error()
				var ve *harnessdef.ValidationError
				if errors.As(err, &ve) {
					msg = "Harness " + id + ": " + ve.Message + "."
					if ve.Field != "" {
						msg = "Harness " + id + ", " + ve.Field + ": " + ve.Message + "."
					}
				}
				c.add(SeverityError, e, CodeHarness, msg)
				break
			}
			if d.StatusFrom == harnessdef.StatusFromBase {
				if overlay == nil {
					overlay, _ = harness.LoadOverlay()
				}
				kind := d.Kind
				if kind == "" {
					kind = overlay[id].Kind
				}
				if kind != harnessdef.KindAdapter {
					c.add(SeverityError, e, CodeHarness, "Harness "+id+", status_from: base is only for a harness of kind adapter.")
					break
				}
			}
		}
	}
}

// overrideLoosening says how going from the harness overrides a to b loosens
// policy, or "" (ADR "Phase 10B restrictive readings", R26): an override can
// change the program a routed feature starts, so adding an entry, or changing
// its command, args, kind or base_commands, loosens. Removing one does not.
func overrideLoosening(a, b map[string]harnessdef.Definition) string {
	for _, id := range slices.Sorted(maps.Keys(b)) {
		old, ok := a[id]
		d, name := b[id], harnessdef.SafeID(id)
		switch {
		case !ok:
			return fmt.Sprintf("Adds the harness override %s, which can choose the program agentflow starts.", name)
		case d.Command != old.Command || d.Kind != old.Kind ||
			!slices.Equal(d.Args, old.Args) || !slices.Equal(d.BaseCommands, old.BaseCommands):
			return fmt.Sprintf("Changes what the harness override %s starts: its command, arguments, kind or base commands.", name)
		}
	}
	return ""
}
