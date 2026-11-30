//go:build race

package ai

import "time"

// raceLimit is TestRedactionIsLinear's limit under -race.
const raceLimit = 8 * time.Second
