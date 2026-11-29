package app

import (
	"context"
	"errors"
	"fmt"

	"github.com/ryanhelms/agentflow/internal/aisession"
	"github.com/ryanhelms/agentflow/internal/config"
	"github.com/ryanhelms/agentflow/internal/harness"
	"github.com/ryanhelms/agentflow/internal/harness/acpregistry"
	"github.com/ryanhelms/agentflow/internal/harness/harnessdef"
	"github.com/ryanhelms/agentflow/internal/plugin/manifest"
)

// Sharing a harness definition (ADR "Phase 10B harness sharing"). The file
// format and its rules are internal/harness (share.go). The add is a
// settings save, which the operation makes (internal/command/ops):
// internal/settings imports this package, so this package cannot.

// AIHarnessShare is a shared harness file, reviewed. Its values were written
// by whoever made the file: data, never instructions.
type AIHarnessShare struct {
	ID         string
	Definition harnessdef.Definition
	// Problems are why the file must not be added; empty means it may be.
	Problems []harness.ShareProblem
}

// AIHarnessExported is a harness as a shared file, with the warnings of the
// export.
type AIHarnessExported struct {
	harness.ShareFile
	Warnings []harness.ShareProblem `json:"warnings,omitempty"`
}

// AIHarnessReview reads the text of a shared harness file. defined are the
// IDs some layer already defines. It writes nothing. A session never adds a
// harness.
func (a *App) AIHarnessReview(ctx context.Context, share string, defined map[string]bool) (AIHarnessShare, error) {
	if a.inSession(ctx) {
		return AIHarnessShare{}, harnessShareNested("add")
	}
	f, problems, err := harness.ParseShare([]byte(share), func(id string) bool { return defined[id] })
	if err != nil {
		return AIHarnessShare{}, fmt.Errorf("not a shared harness file: %w", err)
	}
	return AIHarnessShare{ID: harnessdef.SafeID(f.ID), Definition: f.Definition(), Problems: problems}, nil
}

// AIHarnessExport is the harness id as the registry, agentflow, the enabled
// plugins and the personal overrides define it here, as a shared file. A
// harness that is switched off can be exported too.
func (a *App) AIHarnessExport(ctx context.Context, id string) (AIHarnessExported, error) {
	if a.inSession(ctx) {
		return AIHarnessExported{}, harnessShareNested("export")
	}
	layers, err := a.harnessLayers()
	if err != nil {
		return AIHarnessExported{}, err
	}
	defs, _ := harness.Compose(layers)
	for _, def := range defs {
		if def.ID != id {
			continue
		}
		f, warnings, err := harness.Export(id, def.Definition)
		if errors.Is(err, harness.ErrExportAbsolute) {
			return AIHarnessExported{}, &AIRefusal{Refusal: &aisession.Refusal{Code: "export_absolute",
				Message: "This harness cannot be exported: " + err.Error() + ".",
				Fix:     "Put its program on your PATH and set the harness's command to its name."}}
		}
		if err != nil {
			return AIHarnessExported{}, err
		}
		return AIHarnessExported{ShareFile: f, Warnings: warnings}, nil
	}
	return AIHarnessExported{}, &AIRefusal{Refusal: &aisession.Refusal{Code: aisession.AnswerNotFound,
		Message: "No harness has the ID " + harnessdef.SafeID(id) + ".",
		Fix:     "List them with agentflow ai harnesses --all. A harness that is switched off is not listed, and can still be exported."}}
}

// harnessLayers are the definition layers as detection reads them, with no
// ID left out.
func (a *App) harnessLayers() (harness.Layers, error) {
	layers := harness.Layers{Platform: acpregistry.CurrentPlatform()}
	var err error
	if layers.Catalog, err = acpregistry.Load(); err != nil {
		return layers, err
	}
	if layers.Overlay, err = harness.LoadOverlay(); err != nil {
		return layers, err
	}
	if a.User == nil {
		return layers, nil
	}
	layers.Personal = a.User.AI.Harnesses.Overrides
	home := a.Home
	if home == "" {
		if home, err = config.HomeDir(); err != nil {
			return layers, err
		}
	}
	registry, err := manifest.ReadRegistry(home)
	if err != nil {
		return layers, err
	}
	for _, p := range registry.Plugins {
		if !a.User.Plugins[p.ID].Enabled || p.Manifest.Tier != manifest.TierDeclarative {
			continue
		}
		for _, e := range p.Manifest.Extensions.Harness {
			layers.Plugins = append(layers.Plugins, harness.PluginHarness{Plugin: p.ID, ID: e.ID, Definition: e.Definition})
		}
	}
	return layers, nil
}

func harnessShareNested(verb string) error {
	return &AIRefusal{Refusal: &aisession.Refusal{Code: aisession.RefuseNested,
		Message: "an AI session cannot " + verb + " a harness"}}
}
