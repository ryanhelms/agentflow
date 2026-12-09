SHELL := /usr/bin/env bash
.DEFAULT_GOAL := build

VERSION ?= $(shell git describe --tags --always --dirty 2>/dev/null || echo dev)
COMMIT  ?= $(shell git rev-parse --short HEAD 2>/dev/null || echo none)
DATE    ?= $(shell date -u +%Y-%m-%dT%H:%M:%SZ)
PKG     := github.com/ryanhelms/agentflow/internal/version
LDFLAGS := -s -w -X $(PKG).Version=$(VERSION) -X $(PKG).Commit=$(COMMIT) -X $(PKG).Date=$(DATE)

SHELL_SCRIPTS := install.sh $(wildcard bin/*.sh) $(wildcard scripts/*.sh) .githooks/commit-msg .githooks/pre-push .githooks/post-commit .githooks/claude-pre-bash \
	templates/repo/.agentflow/bin/agentflow \
	templates/repo/.githooks/commit-msg templates/repo/.githooks/pre-commit templates/repo/.githooks/pre-push \
	adapters/claude-code/scripts/launch adapters/claude-code/scripts/agentflow

.PHONY: agent-docs e2e build test vet lint shellcheck actionlint check soak snapshot install-hooks clean console console-check console-test

build: ## Build ./agentflow for this machine
	CGO_ENABLED=0 go build -trimpath -ldflags '$(LDFLAGS)' -o agentflow ./cmd/agentflow

test: ## Run unit tests with the race detector
	go test -race -count=1 ./...

# The soak tests run at smoke scale in `make test`; `make soak` runs them at full scale.
SOAK_PKGS := ./internal/bus/... ./internal/watch ./internal/webui ./internal/aisession

soak: ## Soak tests at full scale (minutes; not run in CI)
	AGENTFLOW_SOAK=1 go test -race -count=1 -run TestSoak -timeout 30m $(SOAK_PKGS)

vet:
	go vet ./...

lint: ## golangci-lint (v2)
	golangci-lint run ./...

shellcheck:
	shellcheck -x $(SHELL_SCRIPTS)

actionlint:
	scripts/lint-workflows.sh

agent-docs: ## CLAUDE.md files must only contain @AGENTS.md; doc links resolve
	scripts/check-agent-docs.sh
	scripts/check-doc-links.sh

console: ## Rebuild the embedded React console (internal/webui/next) from console/; needs Node 22 or later
	cd console && npm ci && npm run levels && npm run build

console-check: ## Types, atomic levels and build of the React console
	cd console && npm ci && npm run typecheck && npm run levels && npm run build

console-test: ## Browser tests of the React console on example data (set AGENTFLOW_TEST_CHROME to use your own Chrome)
	cd console && npm ci && npm test

check: vet test lint shellcheck actionlint agent-docs ## Everything CI runs locally
	@if command -v npm >/dev/null; then $(MAKE) console-check; else echo "npm not found: skipping the React console checks (CI runs them)"; fi
	bash scripts/test-install-sh.sh
	bash scripts/test-changelog.sh
	bash scripts/test-promote-guard.sh
	bash scripts/test-workflow-trust.sh
	@if command -v pwsh >/dev/null; then pwsh -NoProfile -File scripts/test-install-ps1.ps1; fi

snapshot: ## Local multi-platform build, no publish
	goreleaser release --snapshot --clean

e2e: ## Drive the Claude Code plugin end to end with claude -p (uses your Claude account)
	scripts/e2e-claude.sh

install-hooks: build ## Check this repo's commits with the agentflow built from this checkout
	git config core.hooksPath .githooks

clean:
	rm -rf dist agentflow agentflow.exe coverage.out
