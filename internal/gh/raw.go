package gh

// Bounded reads (ADR "Phase 10B CI triage"). The calls of checks.go read
// CI output, which a branch's code, its dependencies or another person's
// pull request can shape, so none of them reads a body whole: JSON stops at
// MaxJSON and a job log at MaxLog, on both backends. The existing calls of
// gh.go and cli.go are unchanged.

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/textproto"
	"net/url"
	"os/exec"
	"regexp"
	"strconv"
	"strings"
	"time"
)

const (
	// MaxJSON is the most a bounded call reads of one JSON response.
	MaxJSON = 1 << 20
	// MaxLog is the most JobLogTail reads of one job log.
	MaxLog = 16 << 20
	// cliHeaderBytes is what the CLI backend allows for the status line and
	// headers that --include prints before the body.
	cliHeaderBytes = 64 << 10
	// errorBodyBytes is what an APIError keeps of a failed response.
	errorBodyBytes = 400
)

var (
	// ErrTooLarge means a bounded response went past its cap before the
	// part agentflow needs ended.
	ErrTooLarge = errors.New("github response is larger than agentflow reads")
	// ErrLogUnavailable means agentflow could not read a job's log: the
	// job was not found, the log did not answer as documented, or it is
	// longer than agentflow reads without a range.
	ErrLogUnavailable = errors.New("github job log unavailable")
)

// capReader reads at most left bytes from r and records whether r held
// more.
type capReader struct {
	r    io.Reader
	left int64
	hit  bool
}

func (c *capReader) Read(p []byte) (int, error) {
	if c.left <= 0 {
		var one [1]byte
		if n, _ := io.ReadFull(c.r, one[:]); n > 0 {
			c.hit = true
		}
		return 0, io.EOF
	}
	if int64(len(p)) > c.left {
		p = p[:c.left]
	}
	n, err := c.r.Read(p)
	c.left -= int64(n)
	return n, err
}

// getStream performs a bounded GET of a REST path and passes the body to
// read, through a reader that stops at MaxJSON bytes. A status of 300 or
// more is an *APIError with at most 400 bytes of the body.
func (c *Client) getStream(ctx context.Context, path string, read func(*capReader) error) error {
	if c.cli != nil {
		return c.cli.getStream(ctx, path, read)
	}
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.API+path, nil)
	if err != nil {
		return err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("X-GitHub-Api-Version", "2022-11-28")
	if c.Token != "" {
		req.Header.Set("Authorization", "Bearer "+c.Token)
	}
	resp, err := c.client(false).Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	return readStream(http.MethodGet, path, resp.StatusCode, resp.Header, resp.Body, read)
}

func readStream(method, path string, status int, header http.Header, body io.Reader, read func(*capReader) error) error {
	if status >= 300 {
		data, _ := io.ReadAll(io.LimitReader(body, errorBodyBytes))
		return decodeResponse(method, path, status, header, data, nil)
	}
	return read(&capReader{r: body, left: MaxJSON})
}

// client is c's HTTP client. With noRedirect it returns every redirect as
// the response, so the caller decides where to go and what to send.
func (c *Client) client(noRedirect bool) *http.Client {
	base := c.http
	if base == nil {
		base = &http.Client{Timeout: requestTimeout}
	}
	if !noRedirect {
		return base
	}
	cp := *base
	cp.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	return &cp
}

// getStream is the CLI backend's bounded GET. It reads gh's standard
// output through a pipe, stops at the status line, the headers and MaxJSON
// bytes of body, and then ends gh, so an endless body is never held.
func (c *cliBackend) getStream(ctx context.Context, path string, read func(*capReader) error) error {
	if len(c.host) > 253 || !hostnamePattern.MatchString(c.host) || c.host == "github.localhost" {
		return errors.New("github cli requires a bare github hostname served over https")
	}
	endpoint, err := cliEndpoint(path)
	if err != nil {
		return err
	}
	args := []string{"api", "--hostname", c.host, "--method", http.MethodGet, "--include",
		"--header", "Accept: application/vnd.github+json",
		"--header", "X-GitHub-Api-Version: 2022-11-28",
		"--", endpoint}
	ctx, cancel := context.WithTimeout(ctx, requestTimeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, c.command, args...)
	cmd.Dir = c.dir
	cmd.Env = cliEnv(cmd.Environ())
	cmd.WaitDelay = time.Second
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	// Discard stderr, which can contain URLs or other sensitive diagnostics.
	if err := cmd.Start(); err != nil {
		if cliCommandMissing(cmd, err) {
			return fmt.Errorf("%w: %w", ErrCLIUnavailable, err)
		}
		return fmt.Errorf("start github cli: %w", err)
	}
	status, header, body, parseErr := readCLIHead(stdout)
	var readErr error
	if parseErr == nil {
		readErr = readStream(http.MethodGet, path, status, header, body, read)
	}
	// Whatever gh still has to print is not read: end it.
	cancel()
	runErr := cmd.Wait()
	if parseErr != nil {
		if exitErr, ok := errors.AsType[*exec.ExitError](runErr); ok && exitErr.ExitCode() == 4 {
			return fmt.Errorf("%w: run gh auth login --hostname %s", ErrAuthentication, c.host)
		}
		return parseErr
	}
	return readErr
}

// repoArg is owner/name as gh's --repo takes it: plain names only, so it
// can never be read as a flag.
var repoArg = regexp.MustCompile(`^[A-Za-z0-9_.][A-Za-z0-9_.-]*/[A-Za-z0-9_.][A-Za-z0-9_.-]*$`)

// jobLog runs `gh run view --job ID --log-failed --repo HOST/OWNER/NAME`,
// gh's documented command for a job's failed steps, and keeps the last
// keep bytes of what it prints, reading at most MaxLog. gh fetches the log
// with its own login; agentflow passes it no token. A log longer than
// MaxLog, or a gh that fails, is ErrLogUnavailable.
func (c *cliBackend) jobLog(ctx context.Context, repo string, job int64, keep int) (LogTail, error) {
	if len(c.host) > 253 || !hostnamePattern.MatchString(c.host) || c.host == "github.localhost" || !repoArg.MatchString(repo) || job <= 0 {
		return LogTail{}, ErrLogUnavailable
	}
	args := []string{"run", "view", "--job", strconv.FormatInt(job, 10), "--log-failed", "--repo", c.host + "/" + repo}
	ctx, cancel := context.WithTimeout(ctx, requestTimeout)
	defer cancel()
	cmd := exec.CommandContext(ctx, c.command, args...)
	cmd.Dir = c.dir
	cmd.Env = cliEnv(cmd.Environ())
	cmd.WaitDelay = time.Second
	// gh's output goes to a writer that keeps the tail and stops at MaxLog;
	// Wait, with WaitDelay, then ends even when a child of gh holds the
	// output open past the timeout.
	tail := newTailBuffer(keep)
	out := &capWriter{w: tail, left: MaxLog, stop: cancel}
	cmd.Stdout = out
	// Discard stderr, which can contain URLs or other sensitive diagnostics.
	if err := cmd.Start(); err != nil {
		if cliCommandMissing(cmd, err) {
			return LogTail{}, fmt.Errorf("%w: %w", ErrCLIUnavailable, err)
		}
		return LogTail{}, fmt.Errorf("start github cli: %w", err)
	}
	runErr := cmd.Wait()
	switch {
	case out.hit:
		return LogTail{}, fmt.Errorf("%w: the log is longer than %d bytes", ErrLogUnavailable, MaxLog)
	case runErr != nil:
		return LogTail{}, fmt.Errorf("%w: gh run view failed", ErrLogUnavailable)
	}
	return tail.result(false), nil
}

// errLogCap stops gh's output at MaxLog.
var errLogCap = errors.New("github job log is longer than agentflow reads")

// capWriter passes at most left bytes to w. Past that it records hit, ends
// the command (stop) and fails the write, so the copy from gh stops.
type capWriter struct {
	w    io.Writer
	left int64
	hit  bool
	stop context.CancelFunc
}

func (c *capWriter) Write(p []byte) (int, error) {
	if int64(len(p)) > c.left {
		n, _ := c.w.Write(p[:c.left])
		c.left, c.hit = 0, true
		c.stop()
		return n, errLogCap
	}
	n, err := c.w.Write(p)
	c.left -= int64(n)
	return n, err
}

// readCLIHead reads the status line and headers gh --include prints and
// returns the body that follows, as a reader. The head may take at most
// cliHeaderBytes.
func readCLIHead(output io.Reader) (int, http.Header, io.Reader, error) {
	reader := bufio.NewReader(io.LimitReader(output, cliHeaderBytes))
	lines := textproto.NewReader(reader)
	line, err := lines.ReadLine()
	proto, status, _ := strings.Cut(line, " ")
	code, _, _ := strings.Cut(status, " ")
	_, _, httpVersion := http.ParseHTTPVersion(proto)
	statusCode, codeErr := strconv.Atoi(code)
	if err != nil || !httpVersion || len(code) != 3 || codeErr != nil || statusCode < 200 || statusCode > 599 {
		return 0, nil, nil, errors.New("github cli response is missing an http status")
	}
	headers, err := lines.ReadMIMEHeader()
	if err != nil {
		return 0, nil, nil, errors.New("github cli response has invalid http headers")
	}
	// The body is what bufio already buffered, then the rest of the pipe
	// with no head cap: the limit reader never reads past what it passed
	// to bufio, so nothing is lost between the two.
	buffered, _ := reader.Peek(reader.Buffered())
	rest := make([]byte, len(buffered))
	copy(rest, buffered)
	return statusCode, http.Header(headers), io.MultiReader(strings.NewReader(string(rest)), output), nil
}

// decodeList decodes the elements of one JSON array from r: the top-level
// array when field is empty, else the array under that key of the
// top-level object. It passes each element to each, stops after max
// elements (0: no limit) and reports truncated when the reader's cap cut
// the array short. A body that ends early without the cap is an error.
func decodeList(r *capReader, field string, maxItems int, each func(json.RawMessage) error) (truncated bool, err error) {
	_, truncated, err = decodeListMeta(r, field, maxItems, each, nil)
	return truncated, err
}

// decodeListMeta is decodeList that also passes every other top-level key
// of the object, before and after the array, to meta (which may be nil),
// and returns how many elements it decoded. A cap hit after the array is
// not a truncation: every element was read.
func decodeListMeta(r *capReader, field string, maxItems int, each func(json.RawMessage) error, meta func(string, json.RawMessage)) (n int, truncated bool, err error) {
	dec := json.NewDecoder(r)
	// Any decode error after the cap is the cap's doing: the elements
	// passed so far are complete, the rest was not read.
	short := func(err error) (int, bool, error) {
		if r.hit {
			return n, true, nil
		}
		return n, false, fmt.Errorf("github response is not the expected json: %w", err)
	}
	delim := func(want json.Delim) error {
		tok, err := dec.Token()
		if err != nil {
			return err
		}
		if d, ok := tok.(json.Delim); !ok || d != want {
			return fmt.Errorf("found %v, want %v", tok, want)
		}
		return nil
	}
	if field != "" {
		if err := delim('{'); err != nil {
			return short(err)
		}
		for {
			if !dec.More() {
				// The object ended without the field: an empty list.
				return 0, false, nil
			}
			tok, err := dec.Token()
			if err != nil {
				return short(err)
			}
			if key, _ := tok.(string); key == field {
				break
			}
			var skip json.RawMessage
			if err := dec.Decode(&skip); err != nil {
				return short(err)
			}
			if key, _ := tok.(string); meta != nil {
				meta(key, skip)
			}
		}
	}
	if err := delim('['); err != nil {
		return short(err)
	}
	for dec.More() {
		if maxItems > 0 && n >= maxItems {
			return n, true, nil
		}
		var raw json.RawMessage
		if err := dec.Decode(&raw); err != nil {
			return short(err)
		}
		if err := each(raw); err != nil {
			return n, false, err
		}
		n++
	}
	if _, err := dec.Token(); err != nil {
		return short(err)
	}
	// The keys after the array, for meta; what cannot be read is left.
	for field != "" && meta != nil && dec.More() {
		tok, err := dec.Token()
		if err != nil {
			break
		}
		var raw json.RawMessage
		if dec.Decode(&raw) != nil {
			break
		}
		if key, ok := tok.(string); ok {
			meta(key, raw)
		}
	}
	return n, false, nil
}

// logLocation asks the documented log endpoint for its redirect and returns
// the download address. It sends the token to the API only, follows no
// redirect itself, and accepts only an https address with no user part.
func (c *Client) logLocation(ctx context.Context, path string) (*url.URL, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, c.API+path, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("Accept", "application/vnd.github+json")
	req.Header.Set("X-GitHub-Api-Version", "2022-11-28")
	if c.Token != "" {
		req.Header.Set("Authorization", "Bearer "+c.Token)
	}
	resp, err := c.client(true).Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	_, _ = io.Copy(io.Discard, io.LimitReader(resp.Body, errorBodyBytes))
	switch resp.StatusCode {
	case http.StatusFound, http.StatusMovedPermanently, http.StatusSeeOther, http.StatusTemporaryRedirect, http.StatusPermanentRedirect:
	default:
		if resp.StatusCode >= 300 {
			return nil, fmt.Errorf("%w: %w", ErrLogUnavailable, decodeResponse(http.MethodGet, path, resp.StatusCode, resp.Header, nil, nil))
		}
		return nil, fmt.Errorf("%w: the log endpoint answered HTTP %d, not a redirect", ErrLogUnavailable, resp.StatusCode)
	}
	loc, err := url.Parse(resp.Header.Get("Location"))
	if err != nil || loc.Scheme != "https" || loc.Host == "" || loc.User != nil {
		return nil, fmt.Errorf("%w: the log redirect is not an https address", ErrLogUnavailable)
	}
	return loc, nil
}

// downloadTail reads the end of the log at loc: one request, with no
// Authorization or other GitHub header, asking for the last rangeBytes
// with a Range header, following no further redirect. A 206 is the range;
// a 200 is the whole log, read up to MaxLog. It keeps the last keep bytes,
// from the start of a line.
func (c *Client) downloadTail(ctx context.Context, loc *url.URL, rangeBytes int64, keep int) (LogTail, error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, loc.String(), nil)
	if err != nil {
		return LogTail{}, err
	}
	req.Header = http.Header{}
	req.Header.Set("Range", "bytes=-"+strconv.FormatInt(rangeBytes, 10))
	resp, err := c.client(true).Do(req)
	if err != nil {
		return LogTail{}, fmt.Errorf("%w: %w", ErrLogUnavailable, err)
	}
	defer resp.Body.Close()
	if resp.StatusCode != http.StatusOK && resp.StatusCode != http.StatusPartialContent {
		return LogTail{}, fmt.Errorf("%w: the log download answered HTTP %d", ErrLogUnavailable, resp.StatusCode)
	}
	body := &capReader{r: resp.Body, left: MaxLog}
	tail := newTailBuffer(keep)
	if _, err := io.Copy(tail, body); err != nil {
		return LogTail{}, fmt.Errorf("%w: %w", ErrLogUnavailable, err)
	}
	if body.hit {
		// The log goes on past what agentflow reads, so its end is unknown.
		return LogTail{}, fmt.Errorf("%w: the log is longer than %d bytes", ErrLogUnavailable, MaxLog)
	}
	partial := false
	if resp.StatusCode == http.StatusPartialContent {
		start, ok := tailRange(resp.Header.Get("Content-Range"))
		if !ok {
			return LogTail{}, fmt.Errorf("%w: the log download's range is not the log's end", ErrLogUnavailable)
		}
		// A range that starts after the first byte left the log's start out.
		partial = start > 0
	}
	return tail.result(partial), nil
}

// tailRange reads "bytes FIRST-LAST/TOTAL" and returns FIRST when LAST is
// the log's last byte: only then is a 206 the log's end.
func tailRange(v string) (int64, bool) {
	rest, ok := strings.CutPrefix(v, "bytes ")
	if !ok {
		return 0, false
	}
	span, total, ok := strings.Cut(rest, "/")
	first, last, ok2 := strings.Cut(span, "-")
	if !ok || !ok2 {
		return 0, false
	}
	f, err1 := strconv.ParseInt(first, 10, 64)
	l, err2 := strconv.ParseInt(last, 10, 64)
	t, err3 := strconv.ParseInt(total, 10, 64)
	if err1 != nil || err2 != nil || err3 != nil || f < 0 || f > l || l != t-1 {
		return 0, false
	}
	return f, true
}

// tailBuffer keeps the last n bytes written to it.
type tailBuffer struct {
	n       int
	buf     []byte
	dropped bool
	last    byte // the last byte dropped
}

func newTailBuffer(n int) *tailBuffer { return &tailBuffer{n: n} }

func (t *tailBuffer) Write(p []byte) (int, error) {
	t.buf = append(t.buf, p...)
	if over := len(t.buf) - t.n; over > 0 {
		t.last = t.buf[over-1]
		t.buf = append(t.buf[:0], t.buf[over:]...)
		t.dropped = true
	}
	return len(p), nil
}

// result is the kept text. When anything before it was left out (by the
// range or the cap), the first line goes too, unless the cap dropped
// exactly up to a line break, so that line is whole.
func (t *tailBuffer) result(partial bool) LogTail {
	text := string(t.buf)
	cut := t.dropped || partial
	whole := t.dropped && t.last == '\n'
	if cut && !whole {
		if i := strings.IndexByte(text, '\n'); i >= 0 {
			text = text[i+1:]
		} else {
			text = ""
		}
	}
	return LogTail{Text: text, Cut: cut}
}
