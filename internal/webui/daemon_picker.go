package webui

import (
	"net/http"
	"path"
	"strings"
	"sync"
	"time"
)

func pickerAsset(w http.ResponseWriter, file, contentType string) {
	b, err := assets.ReadFile("static/" + file)
	if err != nil {
		http.Error(w, "worktree picker unavailable", http.StatusInternalServerError)
		return
	}
	w.Header().Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'")
	w.Header().Set("Content-Type", contentType)
	_, _ = w.Write(b)
}

// nextPickerPolicy is the policy of the React worktree picker: same-origin files only, as
// for the picker of the original console, and the fonts of the console's style sheet.
const nextPickerPolicy = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'"

// nextPickerTypes are the kinds of file the React build holds.
var nextPickerTypes = map[string]string{".js": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8", ".woff2": "font/woff2"}

// nextPickerFile is one file the React picker's routes serve.
type nextPickerFile struct {
	kind string
	body []byte
}

// nextPickerFiles are the files of the React worktree picker by route, read once from the
// embedded React build: the page and the files under assets/. A request chooses among them
// by name and never names a file itself.
var nextPickerFiles = sync.OnceValue(func() map[string]nextPickerFile {
	files := map[string]nextPickerFile{}
	if page, err := nextAssets.ReadFile("next/picker.html"); err == nil {
		files[""] = nextPickerFile{"text/html; charset=utf-8", page}
	}
	entries, _ := nextAssets.ReadDir("next/assets")
	for _, entry := range entries {
		kind := nextPickerTypes[path.Ext(entry.Name())]
		if entry.IsDir() || kind == "" {
			continue
		}
		if body, err := nextAssets.ReadFile("next/assets/" + entry.Name()); err == nil {
			files["assets/"+entry.Name()] = nextPickerFile{kind, body}
		}
	}
	return files
})

// nextPicker serves the React worktree picker of a clone's address: its page at
// /_agentflow/next/ and the files of the embedded React build under assets/. They are the
// same public files a worktree's console serves; none of them holds data of a repository.
func nextPicker(w http.ResponseWriter, route string) bool {
	rest, ok := strings.CutPrefix(route, "/_agentflow/next/")
	if !ok {
		return false
	}
	file, found := nextPickerFiles()[rest]
	if !found {
		return false
	}
	w.Header().Set("Content-Security-Policy", nextPickerPolicy)
	w.Header().Set("Content-Type", file.kind)
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	_, _ = w.Write(file.body)
	return true
}

// Called under the registry lock on a known clone origin.
func (d *daemon) pickerResource(w http.ResponseWriter, r *http.Request, clone registeredWorktree) {
	switch r.URL.Path {
	case "/_agentflow/picker.js":
		pickerAsset(w, "workspace-picker.js", "text/javascript; charset=utf-8")
	case "/_agentflow/appearance.js":
		pickerAsset(w, "appearance.js", "text/javascript; charset=utf-8")
	case "/_agentflow/agentflow-tokens.css":
		pickerAsset(w, "agentflow-tokens.css", "text/css; charset=utf-8")
	case "/_agentflow/style.css":
		pickerAsset(w, "style.css", "text/css; charset=utf-8")
	case "/_agentflow/event-worker.js":
		// One origin-wide URL, so every tab of a clone shares one SharedWorker
		// and therefore one event stream.
		if _, err := assets.ReadFile("static/event-worker.js"); err != nil {
			http.NotFound(w, r)
			return
		}
		pickerAsset(w, "event-worker.js", "text/javascript; charset=utf-8")
	case "/_agentflow/worktrees":
		origin := "http://" + d.publicHost(clone.Host)
		token, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
		_, valid := grantDeadline(token, signature(d.identity, "remember/v1", clone.CloneID+"\x00"+origin), "browser/v1", time.Now(), rememberBrowserFor)
		if !ok || !valid || (r.Header.Get("Origin") != "" && r.Header.Get("Origin") != origin) {
			problem(w, http.StatusUnauthorized, "connect your browser from this clone")
			return
		}
		type choice struct {
			Path string `json:"path"`
			Root string `json:"root"`
		}
		choices := []choice{}
		for _, entry := range d.entries {
			if entry.Host == clone.Host && entry.available() {
				choices = append(choices, choice{"/w/" + entry.ID + "/", entry.Root})
			}
		}
		reply(w, http.StatusOK, choices)
	default:
		if !nextPicker(w, r.URL.Path) {
			http.NotFound(w, r)
		}
	}
}
