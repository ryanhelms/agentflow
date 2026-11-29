package aisession

import (
	"strings"
	"testing"
)

// The four lines that reached the sent context before, and their kin: an
// assignment to a secret-sounding name loses its value, quoted or not.
func TestRedactUnquotedAssignments(t *testing.T) {
	for in, want := range map[string]string{
		"AWS_SECRET_ACCESS_KEY=wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY": "AWS_SECRET_ACCESS_KEY=" + Redacted,
		"AWS_SECRET_ACCESS_KEY=" + strings.Repeat("Zx9", 14):             "AWS_SECRET_ACCESS_KEY=" + Redacted,
		"export API_TOKEN=q8Hd2kLm9Pz4Rt7Vx1Bn6Cy3Fw5Gj0Ks8Ua2Ie4O":      "export API_TOKEN=" + Redacted,
		"password: hunter2hunter2hunter2":                                "password: " + Redacted,
		"db_passwd = s3cr3t-value":                                       "db_passwd = " + Redacted,
		`{"api_key": "abc123def456"}`:                                    `{"api_key": "` + Redacted + `"}`,
		`{\"client-secret\":\"abc123def456\"}`:                           `{\"client-secret\":\"` + Redacted + `\"}`,
		"github_token: 'abc123def456'":                                   "github_token: '" + Redacted + "'",
		"--private-key=MIIEabc":                                          "--private-key=" + Redacted,
		"Access Key: AbCdEf123":                                          "Access Key: " + Redacted,
		"API key = zzz":                                                  "API key = " + Redacted,
		"GOOGLE_CREDENTIALS:=eyJhbGciOi.eyJzdWIi.sig":                    "GOOGLE_CREDENTIALS:=" + Redacted,
		"x\nSECRET=one\nTOKEN=two; next":                                 "x\nSECRET=" + Redacted + "\nTOKEN=" + Redacted + "; next",
		"token=ghp_" + strings.Repeat("A", 36):                           "token=" + Redacted,
	} {
		if got := Redact(in); got != want {
			t.Errorf("Redact(%q) = %q, want %q", in, got, want)
		}
		if again := Redact(Redact(in)); again != Redact(in) {
			t.Errorf("Redact is not idempotent on %q: %q", in, again)
		}
	}
}

// Placeholders hold no secret and stay as they are, so a redacted text
// passes the last secret check (Redact(s) == s).
func TestRedactKeepsPlaceholders(t *testing.T) {
	for _, in := range []string{
		"AWS_SECRET_ACCESS_KEY=$AWS_SECRET",
		"token: ${GITHUB_TOKEN}",
		"password: ${{ secrets.DB_PASSWORD }}",
		"api_key: <your key>",
		"api_key=<KEY>",
		"password: ***",
		`password: ""`,
		"password=",
		"SECRET=" + Redacted,
		"the token is not set",
		"no secret here",
	} {
		if got := Redact(in); got != in {
			t.Errorf("Redact(%q) = %q", in, got)
		}
	}
}

// Sanitize, which every transcript item goes through, redacts them too.
func TestSanitizeRedactsAssignments(t *testing.T) {
	if got := Sanitize("PASSWORD=hunter2hunter2", 0); got != "PASSWORD="+Redacted {
		t.Fatalf("got %q", got)
	}
}
