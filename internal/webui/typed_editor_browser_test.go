package webui

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"
)

// AGENTFLOW_TEST_CHROME is an installed Chrome or Chromium executable. The test
// loads the same embedded editor as the console and uses a private profile.
func TestTypedEditorBrowser(t *testing.T) {
	runBrowserFixture(t, "", func(mux *http.ServeMux, _ string) {
		editor, err := assets.ReadFile("static/typed-editor.js")
		if err != nil {
			t.Fatal(err)
		}
		checks, err := os.ReadFile("testdata/typed-editor-test.js")
		if err != nil {
			t.Fatal(err)
		}
		mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, _ *http.Request) {
			w.Header().Set("Content-Type", "text/html; charset=utf-8")
			_, _ = io.WriteString(w, `<!doctype html><html><body><main id="fixture"></main><script src="/editor.js"></script><script src="/checks.js"></script></body></html>`)
		})
		for route, script := range map[string][]byte{"/editor.js": editor, "/checks.js": checks} {
			mux.HandleFunc("GET "+route, func(w http.ResponseWriter, _ *http.Request) {
				w.Header().Set("Content-Type", "application/javascript")
				_, _ = w.Write(script)
			})
		}
	})
}

func runBrowserFixture(t *testing.T, path string, configure func(*http.ServeMux, string)) {
	t.Helper()
	runBrowserFixtureWithin(t, 30*time.Second, path, configure)
}

// runBrowserFixtureWithin is runBrowserFixture with its own time limit, for a
// fixture that checks a page at several widths and colour schemes.
func runBrowserFixtureWithin(t *testing.T, limit time.Duration, path string, configure func(*http.ServeMux, string)) {
	t.Helper()
	chrome := os.Getenv("AGENTFLOW_TEST_CHROME")
	if chrome == "" {
		t.Skip("set AGENTFLOW_TEST_CHROME to an installed Chrome or Chromium executable")
	}
	mux := http.NewServeMux()
	srv := httptest.NewUnstartedServer(mux)
	defer srv.Close()
	configure(mux, "http://"+srv.Listener.Addr().String())
	result := make(chan string, 1)
	mux.HandleFunc("POST /result", func(w http.ResponseWriter, r *http.Request) {
		body, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 4096))
		if err != nil {
			http.Error(w, "invalid fixture result", http.StatusBadRequest)
			return
		}
		select {
		case result <- string(body):
		default:
		}
		w.WriteHeader(http.StatusNoContent)
	})
	emulate := newEmulation()
	mux.HandleFunc("POST /fixture/emulate", emulate.serve)
	mux.HandleFunc("POST /fixture/shot", emulate.shot)
	mux.HandleFunc("POST /fixture/input", emulate.input)
	srv.Start()
	// Chrome's start has its own allowance, apart from the fixture's limit: the
	// first start on a CI runner is cold and has taken more than 30 s, which
	// used to leave the checks no time at all. The limit counts from the moment
	// the tab is open.
	ctx, cancel := context.WithTimeout(t.Context(), browserStart+limit)
	defer cancel()
	// The profile is not a t.TempDir: Chrome's helper processes can still be
	// writing to it when the test ends (#245), and TempDir's cleanup then fails.
	profile, err := os.MkdirTemp("", "agentflow-chrome-")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { removeProfile(t, profile) })
	flags := []string{"--headless", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
		"--disable-background-networking", "--disable-component-update", "--disable-sync", "--disable-default-apps",
		"--disable-extensions", "--enable-automation", "--use-mock-keychain", "--remote-debugging-port=0",
		"--proxy-server=http://127.0.0.1:1", "--proxy-bypass-list=127.0.0.1", "--user-data-dir=" + profile}
	// The React console is desktop only (Ryan's decision of 2026-12-05), so its
	// tests open a desktop window. The original console's tests keep Chrome's
	// own window size.
	if strings.HasPrefix(t.Name(), "TestNext") {
		flags = append(flags, "--window-size=1440,900")
	}
	cmd := exec.CommandContext(ctx, chrome, append(flags, "about:blank")...)
	// Stop Chrome with SIGTERM, so it shuts down its helper processes, and kill
	// it only if it has not exited 5 s later. Where SIGTERM cannot be sent
	// (Windows), WaitDelay kills it at once.
	cmd.Cancel = func() error { return cmd.Process.Signal(syscall.SIGTERM) }
	cmd.WaitDelay = 5 * time.Second
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	var exitErr error
	done := make(chan struct{})
	go func() { exitErr = cmd.Wait(); close(done) }()
	defer func() { cancel(); <-done }()
	// Explicitly open the fixture. Managed browsers can select a startup page
	// regardless of a URL passed on the command line.
	tab := openFixtureTab(t, ctx, profile, srv.URL+path)
	defer tab.close()
	emulate.attach(tab)
	running := time.NewTimer(limit)
	defer running.Stop()
	select {
	case status := <-result:
		if status != "passed" {
			t.Fatalf("Chromium regression checks failed: %s", status)
		}
	case <-done:
		t.Fatalf("Chromium exited before reporting fixture results: %v", exitErr)
	case <-running.C:
		t.Fatal("timed out waiting for Chromium to run the local fixture")
	case <-ctx.Done():
		t.Fatal("timed out waiting for Chromium to run the local fixture")
	}
}

// browserStart is how long Chrome may take to start and open a tab, before a
// fixture's own time limit begins.
const browserStart = 90 * time.Second

// removeProfile removes a browser profile, retrying for up to 10 s while
// Chrome's last helper processes exit. A profile it still cannot remove is
// reported as an error, never ignored.
func removeProfile(t *testing.T, profile string) {
	t.Helper()
	deadline := time.Now().Add(10 * time.Second)
	for {
		err := os.RemoveAll(profile)
		if err == nil {
			return
		}
		if time.Now().After(deadline) {
			t.Errorf("remove the browser profile %s: %v", profile, err)
			return
		}
		time.Sleep(100 * time.Millisecond)
	}
}

// openFixtureTab connects to a tab's debugging socket and sends the tab to
// the fixture. It takes the page Chrome opened at its start (about:blank on
// the command line), and asks for a new blank tab only when there is none:
// listing tabs is cheap, where making one waits for the browser's main thread
// and timed out on a loaded CI runner. Every step is retried until Chrome
// answers or browserStart has passed. A second blank tab is harmless, where a
// second fixture tab would run the checks twice against one fixture.
func openFixtureTab(t *testing.T, ctx context.Context, profile, fixture string) *cdpConn {
	t.Helper()
	ctx, cancel := context.WithTimeout(ctx, browserStart)
	defer cancel()
	tick := time.NewTicker(50 * time.Millisecond)
	defer tick.Stop()
	last := errors.New("no debugging port yet")
	for {
		select {
		case <-ctx.Done():
			t.Fatalf("Chromium did not open a tab on its local debugging port within %s: %v", browserStart, last)
		case <-tick.C:
		}
		b, err := os.ReadFile(filepath.Join(profile, "DevToolsActivePort"))
		line, _, _ := strings.Cut(string(b), "\n")
		port, parseErr := strconv.ParseUint(line, 10, 16)
		if err != nil || parseErr != nil || port == 0 {
			continue
		}
		origin := "http://127.0.0.1:" + line
		socket, err := firstPage(ctx, origin)
		if err != nil {
			last = err
			continue
		}
		if socket == "" {
			if socket, err = newBlankTab(ctx, origin+"/json/new?"+url.QueryEscape("about:blank")); err != nil {
				last = err
				continue
			}
		}
		tab, err := dialCDP(ctx, socket)
		if err != nil {
			last = err
			continue
		}
		// The page behaves as the focused tab whatever Chrome shows, so focus
		// events reach it: several checks wait for one.
		if err := tab.call("Emulation.setFocusEmulationEnabled", map[string]any{"enabled": true}); err != nil {
			tab.close()
			t.Fatalf("focus the fixture tab: %v", err)
		}
		// AGENTFLOW_TEST_CPU_SLOWDOWN=4 runs the page as on a CPU four times
		// slower, to look for checks that depend on timing. Off by default.
		if rate, _ := strconv.ParseFloat(os.Getenv("AGENTFLOW_TEST_CPU_SLOWDOWN"), 64); rate > 1 {
			if err := tab.call("Emulation.setCPUThrottlingRate", map[string]any{"rate": rate}); err != nil {
				tab.close()
				t.Fatalf("slow the fixture tab down: %v", err)
			}
		}
		if err := tab.call("Page.navigate", map[string]any{"url": fixture}); err != nil {
			tab.close()
			t.Fatalf("open the fixture: %v", err)
		}
		return tab
	}
}

// firstPage returns the debugging socket of a page Chrome already has, or ""
// when it has none. One attempt has 5 s.
func firstPage(ctx context.Context, origin string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, origin+"/json/list", nil)
	if err != nil {
		return "", err
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return "", err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("list the tabs: %s", resp.Status)
	}
	var targets []struct {
		Type   string `json:"type"`
		Socket string `json:"webSocketDebuggerUrl"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<20)).Decode(&targets); err != nil {
		return "", fmt.Errorf("list the tabs: %w", err)
	}
	for _, target := range targets {
		if target.Type == "page" && target.Socket != "" {
			return target.Socket, nil
		}
	}
	return "", nil
}

// newBlankTab asks Chrome for a new tab and returns its debugging socket
// address. One attempt has 5 s.
func newBlankTab(ctx context.Context, target string) (string, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Second)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, http.MethodPut, target, nil)
	if err != nil {
		return "", err
	}
	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return "", err
	}
	defer func() { _ = resp.Body.Close() }()
	if resp.StatusCode != http.StatusOK {
		return "", fmt.Errorf("open a tab: %s", resp.Status)
	}
	var created struct {
		Socket string `json:"webSocketDebuggerUrl"`
	}
	if err := json.NewDecoder(io.LimitReader(resp.Body, 1<<16)).Decode(&created); err != nil {
		return "", fmt.Errorf("open a tab: %w", err)
	}
	if created.Socket == "" {
		return "", errors.New("open a tab: no debugging socket in the answer")
	}
	return created.Socket, nil
}
