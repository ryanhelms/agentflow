package aisession

import (
	"encoding/json"
	"math"
	"os"
	"sync"
)

// harnessProc is harness.pid: the harness's process ID and its start time
// as the OS reports it, so a reader can tell the group still belongs to
// that harness before it kills it ("Phase 7 session host", heartbeat).
type harnessProc struct {
	PID   int    `json:"pid"`
	Start string `json:"start"`
	// Sid is a terminal's POSIX session ID at start (phase 11 P5.11): its
	// group is killed after its leader exited only while a member of that
	// group is still in this session.
	Sid int `json:"sid,omitempty"`
}

func writeHarnessProc(path string, pid int) {
	start, ok := processStart(pid)
	if !ok {
		start = ""
	}
	b, _ := json.Marshal(harnessProc{PID: pid, Start: start})
	_ = writePrivate(path, b)
}

// killLostHarness kills the harness's process group only when the
// process with the stored PID started when the stored start time says;
// otherwise it leaves it.
func killLostHarness(path string) {
	b, err := readGuarded(path, 4096)
	if err != nil {
		return
	}
	var p harnessProc
	if json.Unmarshal(b, &p) != nil || !validProcID(p.PID) || p.Start == "" {
		return
	}
	if start, ok := processStart(p.PID); ok && start == p.Start {
		killGroup(p.PID)
	}
}

// terminalProcs is terminals.json: every terminal process agentflow
// started for the session, with its start time, so a reader that ends a
// lost session can kill their process groups the same careful way.
func addTerminalProc(path string, pid int) {
	terminalProcsMu.Lock()
	defer terminalProcsMu.Unlock()
	var list []harnessProc
	if b, err := readGuarded(path, 1<<20); err == nil {
		_ = json.Unmarshal(b, &list)
	}
	start, _ := processStart(pid)
	// A terminal gets its own group but stays in agentflow's POSIX
	// session, so the session is read from agentflow itself. Reading it
	// from pid races the terminal: once its leader has exited, getsid
	// fails on macOS (the zombie has no session), Sid would be 0, and a
	// group the leader left running would never be killed.
	sid, _ := processSID(os.Getpid())
	list = append(list, harnessProc{PID: pid, Start: start, Sid: sid})
	b, _ := json.Marshal(list)
	_ = writePrivate(path, b)
}

var terminalProcsMu sync.Mutex

// releaseTerminalProc ends a released terminal's group and drops its
// entry (phase 11 P5.11). A group whose leader has exited is killed only as
// a lost session's is: no process at the PID and a member still in the
// recorded POSIX session. The entry goes only after that, so a later reader
// never signals a PID the OS may since have given to someone else.
func releaseTerminalProc(path string, pid int) {
	if p, ok := terminalProcOf(path, pid); ok && validProcID(p.PID) && !processExists(p.PID) && validProcID(p.Sid) && groupInSession(p.PID, p.Sid) {
		killGroup(p.PID)
	}
	removeTerminalProc(path, pid)
}

// terminalProcOf is pid's entry in terminals.json.
func terminalProcOf(path string, pid int) (harnessProc, bool) {
	terminalProcsMu.Lock()
	defer terminalProcsMu.Unlock()
	b, err := readGuarded(path, 1<<20)
	if err != nil {
		return harnessProc{}, false
	}
	var list []harnessProc
	if json.Unmarshal(b, &list) != nil {
		return harnessProc{}, false
	}
	for _, p := range list {
		if p.PID == pid {
			return p, true
		}
	}
	return harnessProc{}, false
}

// removeTerminalProc drops pid's entry from terminals.json.
func removeTerminalProc(path string, pid int) {
	terminalProcsMu.Lock()
	defer terminalProcsMu.Unlock()
	b, err := readGuarded(path, 1<<20)
	if err != nil {
		return
	}
	var list []harnessProc
	if json.Unmarshal(b, &list) != nil {
		return
	}
	kept := list[:0]
	for _, p := range list {
		if p.PID != pid {
			kept = append(kept, p)
		}
	}
	if len(kept) == len(list) {
		return
	}
	b, _ = json.Marshal(kept)
	_ = writePrivate(path, b)
}

// validProcID reports whether n can be a process, group or session ID:
// above 1 and at most 2^31-1, so a negative or wrapped value never
// becomes kill(-1) or a group outside the session.
func validProcID(n int) bool { return n > 1 && n <= math.MaxInt32 }

// killLostTerminals kills each recorded terminal's process group whose
// process still has the recorded start time. When the identity cannot be
// proven it signals nothing (phase 11 P5.11):
//
//   - a process at the PID with another start time is someone else's, so
//     it is left alone;
//   - with no process at the PID, the group is killed only when one of
//     its members is still in the terminal's recorded POSIX session. While
//     any member lives the group's ID cannot be reused.
//
// Entries are dropped only when a terminal is released, so a terminal
// whose leader exited while its children run is still listed here.
func killLostTerminals(path string) {
	b, err := readGuarded(path, 1<<20)
	if err != nil {
		return
	}
	var list []harnessProc
	if json.Unmarshal(b, &list) != nil {
		return
	}
	for _, p := range list {
		if !validProcID(p.PID) || p.Start == "" {
			continue
		}
		if start, ok := processStart(p.PID); ok {
			if start == p.Start {
				killGroup(p.PID)
			}
			continue
		}
		if processExists(p.PID) {
			continue
		}
		if validProcID(p.Sid) && groupInSession(p.PID, p.Sid) {
			killGroup(p.PID)
		}
	}
}
