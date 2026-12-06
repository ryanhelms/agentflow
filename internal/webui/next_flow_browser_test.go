package webui

import (
	"encoding/json"
	"net/http"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
)

// TestNextFlowStatesBrowser follows the file region through empty, error and loaded states.
func TestNextFlowStatesBrowser(t *testing.T) {
	nextLiveFixture(t, "testdata/next/flow-states-test.js", func(mux, worktree *http.ServeMux, s *server) {
		var mode atomic.Int32
		mux.HandleFunc("POST /fixture/config", func(w http.ResponseWriter, r *http.Request) {
			switch r.URL.Query().Get("mode") {
			case "error":
				mode.Store(1)
			case "loaded":
				mode.Store(2)
			default:
				mode.Store(0)
			}
			w.WriteHeader(http.StatusNoContent)
		})
		worktree.HandleFunc("GET /api/state", func(w http.ResponseWriter, r *http.Request) {
			if !s.authorized(r) {
				http.Error(w, "unauthorized", http.StatusUnauthorized)
				return
			}
			state := map[string]any{"root": "/fixture", "repository": "fixture"}
			switch mode.Load() {
			case 0:
				state["config"] = map[string]any{"files": []any{}}
			case 2:
				state["config"] = map[string]any{"files": []any{map[string]any{"path": "flow-map.yml", "content": "defaults: {}\n", "digest": "one", "editable": false}}}
			}
			reply(w, http.StatusOK, state)
		})
	})
}

// TestNextFlowBrowser exercises the real-file candidate and reviewed publication.
func TestNextFlowBrowser(t *testing.T) {
	nextLiveFixture(t, "testdata/next/flow-test.js", func(mux *http.ServeMux, worktree *http.ServeMux, s *server) {
		// What the page sent to preview and publish, in order, for the checks to read.
		var (
			lock sync.Mutex
			sent []map[string]any
		)
		mux.HandleFunc("GET /fixture/flow-sent", func(w http.ResponseWriter, _ *http.Request) {
			lock.Lock()
			defer lock.Unlock()
			reply(w, http.StatusOK, map[string]any{"requests": sent})
		})
		worktree.HandleFunc("GET /api/state", func(w http.ResponseWriter, r *http.Request) {
			if !s.authorized(r) {
				http.Error(w, "unauthorized", http.StatusUnauthorized)
				return
			}
			reply(w, http.StatusOK, map[string]any{"root": "/fixture", "repository": "fixture", "branch": "main", "config": map[string]any{"files": []any{map[string]any{"path": ".agentflow/config.yml", "kind": "Repository", "content": "commit:\n  subject_max: 72\n", "digest": "old", "editable": true}}}})
		})
		worktree.HandleFunc("POST /api/document", func(w http.ResponseWriter, r *http.Request) {
			var in struct {
				Content string `json:"content"`
			}
			if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
				problem(w, 400, "bad input")
				return
			}
			value := 72
			if strings.Contains(in.Content, "73") {
				value = 73
			}
			reply(w, 200, map[string]any{"value": map[string]any{"commit": map[string]any{"subject_max": value}}, "schema": map[string]any{"type": "object", "properties": map[string]any{"commit": map[string]any{"type": "object", "properties": map[string]any{"subject_max": map[string]any{"type": "integer"}}}}}})
		})
		worktree.HandleFunc("POST /api/document/edit", func(w http.ResponseWriter, r *http.Request) {
			if !s.authorized(r) || r.Header.Get("X-Agentflow-Request") != "console" {
				problem(w, 401, "unauthorized")
				return
			}
			var in struct {
				Path      string   `json:"path"`
				Content   string   `json:"content"`
				Base      string   `json:"base_digest"`
				Keys      []string `json:"keys"`
				Operation string   `json:"operation"`
				Value     int      `json:"value"`
			}
			if err := json.NewDecoder(r.Body).Decode(&in); err != nil || in.Path != ".agentflow/config.yml" || in.Content != "commit:\n  subject_max: 72\n" || in.Base != "old" || strings.Join(in.Keys, ".") != "commit.subject_max" || in.Operation != "set" || in.Value != 73 {
				problem(w, 400, "bad field edit")
				return
			}
			reply(w, 200, map[string]any{"content": "commit:\n  subject_max: 73\n"})
		})
		for _, name := range []string{"preview", "publish"} {
			name := name
			worktree.HandleFunc("POST /api/"+name, func(w http.ResponseWriter, r *http.Request) {
				if !s.authorized(r) || r.Header.Get("X-Agentflow-Request") != "console" {
					http.Error(w, "unauthorized", http.StatusUnauthorized)
					return
				}
				var body map[string]any
				if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
					http.Error(w, "bad body", http.StatusBadRequest)
					return
				}
				if body["path"] != ".agentflow/config.yml" || body["base_digest"] != "old" || body["content"] != "commit:\n  subject_max: 73\n" {
					http.Error(w, "bad candidate", http.StatusBadRequest)
					return
				}
				lock.Lock()
				sent = append(sent, map[string]any{"route": name, "title": body["title"], "task_ref": body["task_ref"], "draft": body["draft"], "approval": body["approval"]})
				lock.Unlock()
				if name == "preview" {
					reply(w, http.StatusOK, map[string]any{"approval": "test-approval", "before": "commit:\n  subject_max: 72\n", "after": body["content"], "policy": map[string]any{"action": "console.publish", "level": "confirm", "source": ".agentflow/config.yml"}, "plan": map[string]any{"diff": "-subject_max: 72\n+subject_max: 73\n"}})
					return
				}
				if body["approval"] != "test-approval" {
					http.Error(w, "approval missing", http.StatusForbidden)
					return
				}
				if body["draft"] == true {
					reply(w, http.StatusOK, map[string]any{"state": "Draft pull request opened", "branch": "agentflow/config-7", "url": "https://github.com/example/fixture/pull/7"})
					return
				}
				reply(w, http.StatusOK, map[string]any{"state": "Published"})
			})
		}
	})
}

// TestNextFlowFieldsBrowser exercises structured edits against a deterministic document engine.
func TestNextFlowFieldsBrowser(t *testing.T) {
	flowFieldsFixture(t, "testdata/next/flow-fields-test.js")
}

// TestNextTabsDraftBrowser: a navigation sent to the tab does not leave the worktree with a
// staged edit the browser could not store.
func TestNextTabsDraftBrowser(t *testing.T) {
	flowFieldsFixture(t, "testdata/next/tabs-draft-test.js")
}

func flowFieldsFixture(t *testing.T, checks string) {
	nextLiveFixture(t, checks, func(mux *http.ServeMux, worktree *http.ServeMux, s *server) {
		var revised, ended atomic.Bool
		// The session ends: the next read of the checkout is refused.
		mux.HandleFunc("POST /fixture/end-session", func(w http.ResponseWriter, _ *http.Request) { ended.Store(true); w.WriteHeader(http.StatusNoContent) })
		// Tab control: the calls a tab makes are kept for the checks.
		var tabsMu sync.Mutex
		tabCalls := []map[string]any{}
		for _, path := range []string{"attach", "ack", "leave"} {
			worktree.HandleFunc("POST /api/tabs/"+path, func(w http.ResponseWriter, r *http.Request) {
				var body map[string]any
				_ = json.NewDecoder(r.Body).Decode(&body)
				tabsMu.Lock()
				tabCalls = append(tabCalls, map[string]any{"path": path, "body": body})
				tabsMu.Unlock()
				w.WriteHeader(http.StatusNoContent)
			})
		}
		mux.HandleFunc("GET /fixture/tabs", func(w http.ResponseWriter, _ *http.Request) {
			tabsMu.Lock()
			defer tabsMu.Unlock()
			_ = json.NewEncoder(w).Encode(tabCalls)
		})
		mux.HandleFunc("POST /fixture/revise-file", func(w http.ResponseWriter, _ *http.Request) { revised.Store(true); w.WriteHeader(http.StatusNoContent) })
		worktree.HandleFunc("GET /api/state", func(w http.ResponseWriter, r *http.Request) {
			if ended.Load() || !s.authorized(r) {
				http.Error(w, "unauthorized", http.StatusUnauthorized)
				return
			}
			content, digest := `{"name":"original","items":["a"]}`, "old"
			if revised.Load() {
				content, digest = `{"name":"external","items":["a"]}`, "new"
			}
			reply(w, http.StatusOK, map[string]any{"root": "/fixture", "config": map[string]any{"files": []any{map[string]any{"path": ".agentflow/config.yml", "kind": "Repository", "content": content, "digest": digest, "editable": true}}}})
		})
		schema := map[string]any{"type": "object", "additional_properties": map[string]any{"type": "string"}, "properties": map[string]any{
			"name":  map[string]any{"type": "string"},
			"items": map[string]any{"type": "array", "items": map[string]any{"type": "string"}},
			// The repository's configuration policy: a locked value, and a value limited to a list.
			"tier": map[string]any{"type": "string", "constraint": map[string]any{"lock": true}},
			"mode": map[string]any{"type": "string", "enum": []string{"fast", "safe", "wild"}, "constraint": map[string]any{"allow": []string{"fast", "safe"}, "pattern": "^[a-z]+$"}},
			"keep": map[string]any{"type": "array", "items": map[string]any{"type": "string"}, "constraint": map[string]any{"lock": "append", "allow": []string{"a", "b"}}},
		}}
		worktree.HandleFunc("POST /api/document", func(w http.ResponseWriter, r *http.Request) {
			var in struct {
				Content string `json:"content"`
			}
			if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
				http.Error(w, "bad input", 400)
				return
			}
			var value map[string]any
			if err := json.Unmarshal([]byte(in.Content), &value); err != nil {
				http.Error(w, "bad source", http.StatusUnprocessableEntity)
				return
			}
			reply(w, 200, map[string]any{"value": value, "schema": schema})
		})
		worktree.HandleFunc("POST /api/document/edit", func(w http.ResponseWriter, r *http.Request) {
			var in struct {
				Content   string   `json:"content"`
				Keys      []string `json:"keys"`
				Operation string   `json:"operation"`
				Value     any      `json:"value"`
			}
			if err := json.NewDecoder(r.Body).Decode(&in); err != nil || len(in.Keys) != 1 {
				http.Error(w, "bad edit", 400)
				return
			}
			var value map[string]any
			if err := json.Unmarshal([]byte(in.Content), &value); err != nil {
				http.Error(w, "bad source", http.StatusUnprocessableEntity)
				return
			}
			if in.Operation == "remove" {
				delete(value, in.Keys[0])
			} else {
				value[in.Keys[0]] = in.Value
			}
			content, _ := json.Marshal(value)
			reply(w, 200, map[string]any{"content": string(content)})
		})
	})
}

// TestNextFlowTypedBrowser exercises structured values through ConfigField.
func TestNextFlowTypedBrowser(t *testing.T) { flowFieldsFixture(t, "testdata/next/flow-typed-test.js") }

// TestNextFlowConfigChangeBrowser keeps a candidate when configuration changes on disk.
func TestNextFlowConfigChangeBrowser(t *testing.T) {
	nextLiveFixture(t, "testdata/next/flow-config-change-test.js", func(mux, worktree *http.ServeMux, s *server) {
		var count atomic.Int32
		mux.HandleFunc("GET /fixture/state-count", func(w http.ResponseWriter, _ *http.Request) { reply(w, 200, map[string]int32{"count": count.Load()}) })
		worktree.HandleFunc("GET /api/state", func(w http.ResponseWriter, r *http.Request) {
			if !s.authorized(r) {
				http.Error(w, "unauthorized", http.StatusUnauthorized)
				return
			}
			count.Add(1)
			reply(w, 200, map[string]any{"root": "/fixture", "config": map[string]any{"files": []any{map[string]any{"path": "flow-map.yml", "kind": "Flow map", "content": `{"name":"one"}`, "digest": "one", "editable": true}}}})
		})
		worktree.HandleFunc("POST /api/document", func(w http.ResponseWriter, r *http.Request) {
			var in struct {
				Content string `json:"content"`
			}
			_ = json.NewDecoder(r.Body).Decode(&in)
			var value map[string]any
			if json.Unmarshal([]byte(in.Content), &value) != nil {
				problem(w, 422, "bad source")
				return
			}
			reply(w, 200, map[string]any{"value": value, "schema": map[string]any{"type": "object", "properties": map[string]any{"name": map[string]any{"type": "string"}}}})
		})
		worktree.HandleFunc("POST /api/document/edit", func(w http.ResponseWriter, r *http.Request) {
			var in struct {
				Value string `json:"value"`
			}
			_ = json.NewDecoder(r.Body).Decode(&in)
			content, _ := json.Marshal(map[string]string{"name": in.Value})
			reply(w, 200, map[string]any{"content": string(content)})
		})
	})
}

// TestNextFlowFailureBrowser checks that a failed preview or publication preserves the candidate.
func TestNextFlowFailureBrowser(t *testing.T) {
	nextLiveFixture(t, "testdata/next/flow-failure-test.js", func(_ *http.ServeMux, worktree *http.ServeMux, s *server) {
		var attempts atomic.Int32
		worktree.HandleFunc("GET /api/state", func(w http.ResponseWriter, r *http.Request) {
			if !s.authorized(r) {
				http.Error(w, "unauthorized", http.StatusUnauthorized)
				return
			}
			reply(w, 200, map[string]any{"root": "/fixture", "config": map[string]any{"files": []any{map[string]any{"path": "flow-map.yml", "content": "before\n", "digest": "old", "editable": true}}}})
		})
		worktree.HandleFunc("POST /api/document", func(w http.ResponseWriter, r *http.Request) {
			var in struct {
				Content string `json:"content"`
			}
			_ = json.NewDecoder(r.Body).Decode(&in)
			value := "before"
			if in.Content == "after\n" {
				value = "after"
			}
			reply(w, 200, map[string]any{"value": map[string]any{"name": value}, "schema": map[string]any{"type": "object", "properties": map[string]any{"name": map[string]any{"type": "string"}}}})
		})
		worktree.HandleFunc("POST /api/document/edit", func(w http.ResponseWriter, r *http.Request) {
			var in struct {
				Keys  []string `json:"keys"`
				Value string   `json:"value"`
				Base  string   `json:"base_digest"`
			}
			_ = json.NewDecoder(r.Body).Decode(&in)
			if strings.Join(in.Keys, ".") != "name" || in.Value != "after" || in.Base != "old" {
				problem(w, 400, "bad edit")
				return
			}
			reply(w, 200, map[string]any{"content": "after\n"})
		})
		worktree.HandleFunc("POST /api/preview", func(w http.ResponseWriter, r *http.Request) {
			if !s.authorized(r) || r.Header.Get("X-Agentflow-Request") != "console" {
				problem(w, 401, "unauthorized")
				return
			}
			var in map[string]any
			if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
				problem(w, 400, "bad input")
				return
			}
			if in["path"] != "flow-map.yml" || in["content"] != "after\n" || in["base_digest"] != "old" || in["title"] != "fix: update flow" || in["task_ref"] != "TASK-12" || in["draft"] != true {
				problem(w, 400, "bad candidate metadata")
				return
			}
			if attempts.Add(1) == 1 {
				problem(w, 422, "fixture preview failed")
				return
			}
			reply(w, 200, map[string]any{"approval": "fixture-approval", "plan": map[string]any{"diff": "-before\n+after\n"}})
		})
		worktree.HandleFunc("POST /api/publish", func(w http.ResponseWriter, r *http.Request) {
			var in map[string]any
			_ = json.NewDecoder(r.Body).Decode(&in)
			if in["approval"] != "fixture-approval" {
				problem(w, 403, "approval missing")
				return
			}
			problem(w, 409, "fixture publication failed")
		})
	})
}
