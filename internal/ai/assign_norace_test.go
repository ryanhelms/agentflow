//go:build !race

package ai

import "time"

// raceLimit is TestRedactionIsLinear's limit without -race.
const raceLimit = time.Second
