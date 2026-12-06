package webui

import (
	"bufio"
	"context"
	"crypto/rand"
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"strconv"
	"sync"
	"time"
)

// cdpConn is a DevTools protocol connection to one browser tab, enough for a
// browser test to set the tab's viewport and emulated media. It speaks the
// WebSocket protocol itself (RFC 6455, text frames only) because the module
// has no WebSocket package and takes no new dependency.
type cdpConn struct {
	mu   sync.Mutex
	conn net.Conn
	r    *bufio.Reader
	next int
}

// dialCDP opens the tab's debugging socket, a ws://127.0.0.1:port/... address
// that Chrome gave for the tab.
func dialCDP(ctx context.Context, address string) (*cdpConn, error) {
	u, err := url.Parse(address)
	if err != nil || u.Scheme != "ws" {
		return nil, fmt.Errorf("not a debugging socket address: %q", address)
	}
	var d net.Dialer
	conn, err := d.DialContext(ctx, "tcp", u.Host)
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, 16)
	if _, err := rand.Read(nonce); err != nil {
		_ = conn.Close()
		return nil, err
	}
	// No Origin header: Chrome refuses a debugging socket opened by a page.
	request := "GET " + u.RequestURI() + " HTTP/1.1\r\nHost: " + u.Host + "\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n" +
		"Sec-WebSocket-Key: " + base64.StdEncoding.EncodeToString(nonce) + "\r\nSec-WebSocket-Version: 13\r\n\r\n"
	if _, err := io.WriteString(conn, request); err != nil {
		_ = conn.Close()
		return nil, err
	}
	r := bufio.NewReader(conn)
	resp, err := http.ReadResponse(r, nil)
	if err != nil {
		_ = conn.Close()
		return nil, err
	}
	// The answer to an upgrade has no body; the connection stays open.
	_ = resp.Body.Close()
	if resp.StatusCode != http.StatusSwitchingProtocols {
		_ = conn.Close()
		return nil, fmt.Errorf("debugging socket: %s", resp.Status)
	}
	return &cdpConn{conn: conn, r: r}, nil
}

func (c *cdpConn) close() { _ = c.conn.Close() }

// call sends one command and waits for its answer. Events and the answers of
// other commands are skipped.
func (c *cdpConn) call(method string, params any) error {
	_, err := c.ask(method, params)
	return err
}

// ask is call with the command's result.
func (c *cdpConn) ask(method string, params any) (json.RawMessage, error) {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.next++
	id := c.next
	body, err := json.Marshal(map[string]any{"id": id, "method": method, "params": params})
	if err != nil {
		return nil, err
	}
	_ = c.conn.SetDeadline(time.Now().Add(20 * time.Second))
	if err := c.write(1, body); err != nil {
		return nil, err
	}
	for {
		message, err := c.read()
		if err != nil {
			return nil, err
		}
		var answer struct {
			ID     int             `json:"id"`
			Result json.RawMessage `json:"result"`
			Error  *struct {
				Message string `json:"message"`
			} `json:"error"`
		}
		if json.Unmarshal(message, &answer) != nil || answer.ID != id {
			continue
		}
		if answer.Error != nil {
			return nil, fmt.Errorf("%s: %s", method, answer.Error.Message)
		}
		return answer.Result, nil
	}
}

// write sends one masked frame, as a client must.
func (c *cdpConn) write(opcode byte, payload []byte) error {
	header := []byte{0x80 | opcode}
	switch n := len(payload); {
	case n < 126:
		header = append(header, 0x80|byte(n))
	case n < 1<<16:
		header = append(header, 0x80|126)
		header = binary.BigEndian.AppendUint16(header, uint16(n))
	default:
		header = append(header, 0x80|127)
		header = binary.BigEndian.AppendUint64(header, uint64(n))
	}
	mask := make([]byte, 4)
	if _, err := rand.Read(mask); err != nil {
		return err
	}
	header = append(header, mask...)
	for i, b := range payload {
		header = append(header, b^mask[i%4])
	}
	_, err := c.conn.Write(header)
	return err
}

// read returns the next whole text message. It answers a ping and joins a
// message sent in several frames.
func (c *cdpConn) read() ([]byte, error) {
	var message []byte
	for {
		head := make([]byte, 2)
		if _, err := io.ReadFull(c.r, head); err != nil {
			return nil, err
		}
		size := uint64(head[1] & 0x7f)
		switch size {
		case 126:
			ext := make([]byte, 2)
			if _, err := io.ReadFull(c.r, ext); err != nil {
				return nil, err
			}
			size = uint64(binary.BigEndian.Uint16(ext))
		case 127:
			ext := make([]byte, 8)
			if _, err := io.ReadFull(c.r, ext); err != nil {
				return nil, err
			}
			size = binary.BigEndian.Uint64(ext)
		}
		if head[1]&0x80 != 0 || size > 64<<20 {
			return nil, errors.New("debugging socket: unexpected frame")
		}
		payload := make([]byte, size)
		if _, err := io.ReadFull(c.r, payload); err != nil {
			return nil, err
		}
		switch head[0] & 0x0f {
		case 8:
			return nil, errors.New("debugging socket closed")
		case 9:
			if err := c.write(10, payload); err != nil {
				return nil, err
			}
			continue
		case 10:
			continue
		}
		message = append(message, payload...)
		if head[0]&0x80 != 0 {
			return message, nil
		}
	}
}

// emulate sets the tab's viewport width and its emulated media. scheme is
// "light" or "dark"; forced turns forced colours on. A width of 0 clears the
// viewport override.
func (c *cdpConn) emulate(width int, scheme string, forced bool) error {
	if width == 0 {
		if err := c.call("Emulation.clearDeviceMetricsOverride", map[string]any{}); err != nil {
			return err
		}
	} else if err := c.call("Emulation.setDeviceMetricsOverride", map[string]any{"width": width, "height": 900, "deviceScaleFactor": 1, "mobile": false}); err != nil {
		return err
	}
	features := []map[string]string{{"name": "forced-colors", "value": map[bool]string{true: "active", false: "none"}[forced]}}
	if scheme == "light" || scheme == "dark" {
		features = append(features, map[string]string{"name": "prefers-color-scheme", "value": scheme})
	}
	return c.call("Emulation.setEmulatedMedia", map[string]any{"features": features})
}

// emulation serves POST /fixture/emulate?width=360&scheme=dark&forced=1, which
// a checks file calls to change its own tab. The answer is 204 once Chrome has
// applied the change, so the checks file must still assert what it asked for:
// innerWidth, the theme and the forced-colors media query.
type emulation struct {
	ready chan struct{}
	conn  *cdpConn
}

func newEmulation() *emulation { return &emulation{ready: make(chan struct{})} }

func (e *emulation) attach(conn *cdpConn) { e.conn = conn; close(e.ready) }

func (e *emulation) serve(w http.ResponseWriter, r *http.Request) {
	select {
	case <-e.ready:
	case <-r.Context().Done():
		return
	}
	query := r.URL.Query()
	width, err := strconv.Atoi(query.Get("width"))
	if err != nil || width < 0 || width > 4000 {
		http.Error(w, "width must be a number of CSS pixels", http.StatusBadRequest)
		return
	}
	if err := e.conn.emulate(width, query.Get("scheme"), query.Get("forced") == "1"); err != nil {
		http.Error(w, err.Error(), http.StatusBadGateway)
		return
	}
	// height is optional: a window of another height than emulate's own 900 pixels.
	if height, err := strconv.Atoi(query.Get("height")); err == nil && width > 0 && height > 0 && height <= 4000 {
		if err := e.conn.call("Emulation.setDeviceMetricsOverride", map[string]any{"width": width, "height": height, "deviceScaleFactor": 1, "mobile": false}); err != nil {
			http.Error(w, err.Error(), http.StatusBadGateway)
			return
		}
	}
	w.WriteHeader(http.StatusNoContent)
}

// keyCodes are the keys POST /fixture/input can press: the ones that scroll a page.
var keyCodes = map[string]int{"PageDown": 34, "PageUp": 33, "End": 35, "Home": 36, "ArrowDown": 40, "ArrowUp": 38, " ": 32}

// input serves POST /fixture/input?key=PageDown and POST /fixture/input?x=10&y=20, which a checks
// file calls to press a key or to click in its own tab as a person does. A script's own
// dispatchEvent does not scroll a page or move the focus; Chrome's input does.
func (e *emulation) input(w http.ResponseWriter, r *http.Request) {
	select {
	case <-e.ready:
	case <-r.Context().Done():
		return
	}
	query := r.URL.Query()
	var err error
	if key := query.Get("key"); key != "" {
		code, ok := keyCodes[key]
		if !ok {
			http.Error(w, "key is not one the fixture can press", http.StatusBadRequest)
			return
		}
		name := key
		if key == " " {
			name = "Space"
		}
		stroke := map[string]any{"type": "rawKeyDown", "key": key, "code": name, "windowsVirtualKeyCode": code, "nativeVirtualKeyCode": code}
		if key == " " {
			stroke["type"], stroke["text"] = "keyDown", " "
		}
		if err = e.conn.call("Input.dispatchKeyEvent", stroke); err == nil {
			err = e.conn.call("Input.dispatchKeyEvent", map[string]any{"type": "keyUp", "key": key, "code": name, "windowsVirtualKeyCode": code, "nativeVirtualKeyCode": code})
		}
	} else {
		x, errX := strconv.ParseFloat(query.Get("x"), 64)
		y, errY := strconv.ParseFloat(query.Get("y"), 64)
		if errX != nil || errY != nil {
			http.Error(w, "input needs a key, or x and y in CSS pixels", http.StatusBadRequest)
			return
		}
		for _, kind := range []string{"mousePressed", "mouseReleased"} {
			if err = e.conn.call("Input.dispatchMouseEvent", map[string]any{"type": kind, "x": x, "y": y, "button": "left", "clickCount": 1}); err != nil {
				break
			}
		}
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadGateway)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

// region scrolls the first element that matches selector into view and returns where it sits in
// the window, in CSS pixels. The console scrolls inside its shell, so page coordinates would miss it.
func (c *cdpConn) region(selector string) (map[string]any, error) {
	name, err := json.Marshal(selector)
	if err != nil {
		return nil, err
	}
	answer, err := c.ask("Runtime.evaluate", map[string]any{"returnByValue": true, "expression": `(() => { const node = document.querySelector(` + string(name) +
		`); if (!node) return ""; node.scrollIntoView({block: "start"}); const box = node.getBoundingClientRect(); return JSON.stringify({x: Math.max(0, box.x), y: Math.max(0, box.y), width: box.width, height: Math.min(box.height, innerHeight - Math.max(0, box.y))}); })()`})
	if err != nil {
		return nil, err
	}
	var value struct {
		Result struct {
			Value string `json:"value"`
		} `json:"result"`
	}
	if err := json.Unmarshal(answer, &value); err != nil {
		return nil, err
	}
	box := map[string]any{}
	if value.Result.Value == "" {
		return nil, fmt.Errorf("no element matches %q", selector)
	}
	if err := json.Unmarshal([]byte(value.Result.Value), &box); err != nil {
		return nil, err
	}
	box["scale"] = 1
	return box, nil
}

// screenshotOf returns a PNG of the element that matches selector, or of the whole page
// (not only the window) without one.
func (c *cdpConn) screenshotOf(selector string) ([]byte, error) {
	if selector != "" {
		clip, err := c.region(selector)
		if err != nil {
			return nil, err
		}
		shot, err := c.ask("Page.captureScreenshot", map[string]any{"format": "png", "clip": clip})
		if err != nil {
			return nil, err
		}
		var picture struct {
			Data []byte `json:"data"`
		}
		if err := json.Unmarshal(shot, &picture); err != nil {
			return nil, err
		}
		return picture.Data, nil
	}
	metrics, err := c.ask("Page.getLayoutMetrics", map[string]any{})
	if err != nil {
		return nil, err
	}
	var layout struct {
		Size struct {
			Width  float64 `json:"width"`
			Height float64 `json:"height"`
		} `json:"cssContentSize"`
	}
	if err := json.Unmarshal(metrics, &layout); err != nil {
		return nil, err
	}
	shot, err := c.ask("Page.captureScreenshot", map[string]any{"format": "png", "captureBeyondViewport": true,
		"clip": map[string]any{"x": 0, "y": 0, "width": layout.Size.Width, "height": min(layout.Size.Height, 12000), "scale": 1}})
	if err != nil {
		return nil, err
	}
	var picture struct {
		Data []byte `json:"data"`
	}
	if err := json.Unmarshal(shot, &picture); err != nil {
		return nil, err
	}
	return picture.Data, nil
}

// shot serves POST /fixture/shot?name=overview-dark-360. With
// AGENTFLOW_TEST_SCREENSHOTS set to a folder it writes a picture of the page
// there, for a person's design review; otherwise it does nothing.
// With width and scheme it sets that viewport and colour scheme for the
// picture only and clears them after; with clip (a CSS selector) the picture
// shows that element alone. A run without the folder is not changed at all.
func (e *emulation) shot(w http.ResponseWriter, r *http.Request) {
	dir := os.Getenv("AGENTFLOW_TEST_SCREENSHOTS")
	name := r.URL.Query().Get("name")
	if dir == "" || name == "" || name != filepath.Base(name) {
		w.WriteHeader(http.StatusNoContent)
		return
	}
	select {
	case <-e.ready:
	case <-r.Context().Done():
		return
	}
	query := r.URL.Query()
	width, _ := strconv.Atoi(query.Get("width"))
	if width > 0 && width <= 4000 {
		err := e.conn.emulate(width, query.Get("scheme"), false)
		if err == nil { // a tall window, so a whole panel fits in one picture
			err = e.conn.call("Emulation.setDeviceMetricsOverride", map[string]any{"width": width, "height": 2400, "deviceScaleFactor": 1, "mobile": false})
		}
		if err != nil {
			http.Error(w, err.Error(), http.StatusBadGateway)
			return
		}
		defer func() { _ = e.conn.emulate(0, "", false) }()
		time.Sleep(400 * time.Millisecond) // let the page lay out at the new width
	}
	picture, err := e.conn.screenshotOf(query.Get("clip"))
	if err == nil {
		err = os.WriteFile(filepath.Join(dir, name+".png"), picture, 0600)
	}
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadGateway)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}
