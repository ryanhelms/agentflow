//go:build !darwin && !linux

package gh

import "testing"

func ciBoundedCLI(t *testing.T) { t.Skip("the fake gh is a shell script") }
