//go:build race

package boundary

// raceSlowdown scales time limits in tests: the race detector makes code
// several times slower. A quadratic reading of a worst line still takes
// far longer than the scaled limit.
const raceSlowdown = 10
