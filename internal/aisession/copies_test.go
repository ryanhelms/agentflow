package aisession

import "testing"

func TestSecretCopies(t *testing.T) {
	out := SecretCopies("M\x00a.go\x00C075\x00.env\x00settings.txt\x00R100\x00config/.env\x00x/app.txt\x00C090\x00a.go\x00b.go\x00A\x00new.txt\x00")
	if len(out) != 2 || out["settings.txt"] != ".env" || out["x/app.txt"] != "config/.env" {
		t.Errorf("copies %v", out)
	}
}
