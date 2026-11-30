//go:build !race

package boundary

// raceSlowdown scales time limits in tests: the race detector makes code
// several times slower.
const raceSlowdown = 1
