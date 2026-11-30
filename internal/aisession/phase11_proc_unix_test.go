//go:build linux || darwin

package aisession

import (
	"bufio"
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"syscall"
	"testing"
	"time"
)

// startOrphanGroup starts a terminal-like process group whose leader exits
// while its child keeps running, records it as a terminal does, and
// returns the record's path, the group and the child's PID.
func startOrphanGroup(t *testing.T) (path string, pgid, child int) {
	t.Helper()
	cmd := exec.Command("/bin/sh", "-c", "sleep 30 & echo $!; read x")
	setTerminalGroup(cmd)
	in, err := cmd.StdinPipe()
	if err != nil {
		t.Fatal(err)
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	line, err := bufio.NewReader(out).ReadString('\n')
	if err != nil {
		t.Fatal(err)
	}
	child, err = strconv.Atoi(strings.TrimSpace(line))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = syscall.Kill(child, syscall.SIGKILL) })
	path = filepath.Join(t.TempDir(), "terminals.json")
	addTerminalProc(path, cmd.Process.Pid)
	_ = in.Close()
	_ = cmd.Wait() // the leader exits; the child stays in its group
	return path, cmd.Process.Pid, child
}

func alive(pid int) bool { _, ok := processStart(pid); return ok }

// P5.11: ending a lost session kills a terminal's group whose leader has
// exited while a child runs; a record whose session ID no member has is
// not signalled.
func TestPhase11LostTerminalGroupWithoutLeader(t *testing.T) {
	path, pgid, child := startOrphanGroup(t)
	if !alive(child) || alive(pgid) {
		t.Fatalf("setup: child alive %v, leader alive %v", alive(child), alive(pgid))
	}
	killLostTerminals(path)
	deadline := time.Now().Add(5 * time.Second)
	for alive(child) && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	if alive(child) {
		t.Fatal("the child of an exited leader survived the lost session")
	}

	path, pgid, child = startOrphanGroup(t)
	var list []harnessProc
	b, _ := os.ReadFile(path)
	if err := json.Unmarshal(b, &list); err != nil || len(list) != 1 || list[0].Sid <= 1 {
		t.Fatalf("record %s: %v", b, err)
	}
	list[0].Sid += 7919 // a session no member of the group is in
	b, _ = json.Marshal(list)
	if err := os.WriteFile(path, b, 0o600); err != nil {
		t.Fatal(err)
	}
	killLostTerminals(path)
	time.Sleep(200 * time.Millisecond)
	if !alive(child) {
		t.Fatal("a group with no member in the recorded session was signalled")
	}
	if !groupInSession(pgid, list[0].Sid-7919) || groupInSession(pgid, list[0].Sid) {
		t.Error("groupInSession does not tell the sessions apart")
	}
}

// P5.11: a terminal whose leader exits before agentflow records it still
// gets its POSIX session recorded, so releasing it kills the child the
// leader left running. On macOS getsid fails on the exited, unreaped
// leader; the record must not depend on it.
func TestPhase11TerminalRecordedAfterLeaderExited(t *testing.T) {
	cmd := exec.Command("/bin/sh", "-c", "sleep 30 & echo $!")
	setTerminalGroup(cmd)
	out, err := cmd.StdoutPipe()
	if err != nil {
		t.Fatal(err)
	}
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	line, err := bufio.NewReader(out).ReadString('\n')
	if err != nil {
		t.Fatal(err)
	}
	child, err := strconv.Atoi(strings.TrimSpace(line))
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = syscall.Kill(child, syscall.SIGKILL) })
	leader := cmd.Process.Pid
	// Wait until the leader has exited but is not yet reaped: the state a
	// slow recorder finds it in.
	deadline := time.Now().Add(5 * time.Second)
	for {
		st, _ := exec.Command("/bin/ps", "-o", "stat=", "-p", strconv.Itoa(leader)).Output()
		if strings.HasPrefix(strings.TrimSpace(string(st)), "Z") {
			break
		}
		if time.Now().After(deadline) {
			t.Fatalf("the leader did not exit: state %q", st)
		}
		time.Sleep(10 * time.Millisecond)
	}
	path := filepath.Join(t.TempDir(), "terminals.json")
	addTerminalProc(path, leader)
	_ = cmd.Wait()

	p, ok := terminalProcOf(path, leader)
	if !ok || !validProcID(p.Sid) {
		t.Fatalf("record %+v, found %v: no session recorded", p, ok)
	}
	releaseTerminalProc(path, leader)
	deadline = time.Now().Add(5 * time.Second)
	for alive(child) && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	if alive(child) {
		t.Fatal("the child of a leader that exited before it was recorded survived its release")
	}
}

// startGroupLeader starts a live process that leads its own group, as a
// terminal does.
func startGroupLeader(t *testing.T) int {
	t.Helper()
	cmd := exec.Command("/bin/sleep", "30")
	setTerminalGroup(cmd)
	if err := cmd.Start(); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = syscall.Kill(-cmd.Process.Pid, syscall.SIGKILL); _ = cmd.Wait() })
	return cmd.Process.Pid
}

func writeTerminalProcs(t *testing.T, list []harnessProc) string {
	t.Helper()
	path := filepath.Join(t.TempDir(), "terminals.json")
	b, _ := json.Marshal(list)
	if err := os.WriteFile(path, b, 0o600); err != nil {
		t.Fatal(err)
	}
	return path
}

// P5.11: a process at the recorded PID with another start time is someone
// else's (a reused PID in the same terminal session), so nothing is
// signalled, even though its group is in the recorded session.
func TestPhase11LostTerminalReusedPIDIsLeft(t *testing.T) {
	pid := startGroupLeader(t)
	sid, ok := processSID(pid)
	if !ok {
		t.Fatal("no session ID")
	}
	killLostTerminals(writeTerminalProcs(t, []harnessProc{{PID: pid, Start: "not its start time", Sid: sid}}))
	time.Sleep(200 * time.Millisecond)
	if !alive(pid) {
		t.Fatal("a process with another start time was killed")
	}
}

// P5.11: a PID or session ID above 2^31-1 is refused, never truncated to
// a real group.
func TestPhase11LostTerminalOutOfRangeIDs(t *testing.T) {
	pid := startGroupLeader(t)
	start, _ := processStart(pid)
	sid, _ := processSID(pid)
	path := writeTerminalProcs(t, []harnessProc{
		{PID: pid + 1<<32, Start: start, Sid: sid},
		{PID: -pid, Start: start, Sid: sid},
	})
	killLostTerminals(path)
	time.Sleep(200 * time.Millisecond)
	if !alive(pid) {
		t.Fatal("an out-of-range PID reached a real group")
	}
	if validProcID(1<<31) || validProcID(1) || validProcID(-5) || !validProcID(1<<31-1) {
		t.Error("validProcID bounds")
	}

	path2, _, child := startOrphanGroup(t)
	var list []harnessProc
	b, _ := os.ReadFile(path2)
	_ = json.Unmarshal(b, &list)
	list[0].Sid += 1 << 32
	killLostTerminals(writeTerminalProcs(t, list))
	time.Sleep(200 * time.Millisecond)
	if !alive(child) {
		t.Fatal("an out-of-range session ID was used")
	}
}

// P5.11: a released or exited terminal's entry is dropped; the others stay.
func TestPhase11TerminalProcRemoved(t *testing.T) {
	path := filepath.Join(t.TempDir(), "terminals.json")
	a, b := startGroupLeader(t), startGroupLeader(t)
	addTerminalProc(path, a)
	addTerminalProc(path, b)
	removeTerminalProc(path, a)
	var list []harnessProc
	raw, _ := os.ReadFile(path)
	if err := json.Unmarshal(raw, &list); err != nil || len(list) != 1 || list[0].PID != b {
		t.Fatalf("after removing %d: %s", a, raw)
	}
	removeTerminalProc(path, a) // already gone: no change, no error
	removeTerminalProc(filepath.Join(t.TempDir(), "missing.json"), a)
}

// P5.11: ending a terminal whose leader exited signals its group only
// when its identity is proven: with a session ID none of its members has,
// nothing is signalled, and the entry is still dropped.
func TestPhase11ReleaseExitedGroupNeedsIdentity(t *testing.T) {
	path, pgid, child := startOrphanGroup(t)
	var list []harnessProc
	b, _ := os.ReadFile(path)
	if err := json.Unmarshal(b, &list); err != nil || len(list) != 1 {
		t.Fatalf("record %s: %v", b, err)
	}
	list[0].Sid += 7919
	b, _ = json.Marshal(list)
	if err := os.WriteFile(path, b, 0o600); err != nil {
		t.Fatal(err)
	}
	releaseTerminalProc(path, pgid)
	time.Sleep(200 * time.Millisecond)
	if !alive(child) {
		t.Fatal("a group whose identity was not proven was signalled")
	}
	if b, _ := os.ReadFile(path); string(b) != "[]" {
		t.Errorf("the entry stayed: %s", b)
	}
	path, pgid, child = startOrphanGroup(t)
	releaseTerminalProc(path, pgid)
	deadline := time.Now().Add(5 * time.Second)
	for alive(child) && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	if alive(child) {
		t.Fatal("the proven group's child survived")
	}
}
