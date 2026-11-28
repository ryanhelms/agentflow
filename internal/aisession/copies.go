package aisession

import "strings"

// CopyDetection are the git diff flags that look for copies from every
// file, changed or not, for SecretCopies. -l0 lifts diff.renameLimit, past
// which git skips rename and copy detection and says so only on stderr.
var CopyDetection = []string{"--name-status", "-z", "-C", "--find-copies-harder", "-l0"}

// SecretCopies reads the output of git diff with CopyDetection and returns
// each file a change copied or renamed from a secret file, mapped to that
// source: its content may be the secret under another name. A copy git
// cannot relate to its source (one edited past git's similarity threshold)
// is not found.
func SecretCopies(nameStatusZ string) map[string]string {
	out := map[string]string{}
	f := strings.Split(nameStatusZ, "\x00")
	for i := 0; i < len(f); i++ {
		st := f[i]
		if st == "" {
			continue
		}
		if st[0] == 'C' || st[0] == 'R' {
			if i+2 >= len(f) {
				break
			}
			src, dst := f[i+1], f[i+2]
			if IsSecretFile(src) && !IsSecretFile(dst) {
				out[dst] = src
			}
			i += 2
			continue
		}
		i++ // one path
	}
	return out
}
