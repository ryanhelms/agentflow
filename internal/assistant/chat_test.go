package assistant_test

import (
	"errors"
	"fmt"
	"testing"
	"time"

	"github.com/ryanhelms/agentflow/internal/assistant"
)

func TestValidThread(t *testing.T) {
	for id, want := range map[string]bool{
		"3f2b8a9e-1c4d-4e6f-9a0b-1234567890ab": true, "thread_0001": true, "abc": false, "": false,
		"a/b/c/d/e/f/g": false, "has space 123": false, "a\nb123456": false,
	} {
		if assistant.ValidThread(id) != want {
			t.Errorf("ValidThread(%q) = %v", id, !want)
		}
	}
	if assistant.ValidConfirm("cf_nope") || !assistant.ValidConfirm("cf_00000000000000000000000000000000") {
		t.Error("ValidConfirm")
	}
}

func TestChatConfirmIsUsedOnce(t *testing.T) {
	now := time.Now()
	c := &assistant.Chat{Thread: "thread-0001"}
	if !c.Begin(now) || c.Begin(now) {
		t.Fatal("Begin")
	}
	id := c.Keep("tok", now)
	if err := c.Decide("cf_00000000000000000000000000000000", true, now); err == nil {
		t.Error("another ID decided")
	}
	if err := c.Decide(id, true, now.Add(assistant.ConfirmTTL+time.Second)); err == nil {
		t.Error("an expired confirmation decided")
	}
	if err := c.Decide(id, true, now); err != nil {
		t.Fatal(err)
	}
	if !<-c.Decision() || c.Token() != "tok" {
		t.Error("decision or token")
	}
	if err := c.Decide(id, true, now); err == nil {
		t.Error("used twice")
	}
	c.End(now)
	if c.Token() != "" || c.Running() {
		t.Error("End keeps the token")
	}
}

func TestRegistryBoundsChats(t *testing.T) {
	r := assistant.NewRegistry()
	now := time.Now()
	var running []*assistant.Chat
	for i := range assistant.MaxChats {
		c, err := r.Get(fmt.Sprintf("thread-%02d-0001", i))
		if err != nil {
			t.Fatal(err)
		}
		c.Begin(now.Add(time.Duration(i) * time.Second))
		running = append(running, c)
	}
	if _, err := r.Get("thread-new-00001"); !errors.Is(err, assistant.ErrFull) {
		t.Fatalf("every chat running: %v", err)
	}
	running[3].End(now)
	if _, err := r.Get("thread-new-00001"); err != nil {
		t.Fatalf("an ended chat makes room: %v", err)
	}
	if _, ok := r.Lookup(running[3].Thread); ok {
		t.Error("the ended chat is still held")
	}
}
