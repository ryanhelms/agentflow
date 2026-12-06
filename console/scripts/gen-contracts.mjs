// Writes src/console/contracts/wire.gen.ts from the Go projection states (output, never
// committed). The generator is the Go test internal/webui/console_contracts_test.go, so the
// types and decoders cannot drift from the structs: this runs before every type check and build.
//
//   node scripts/gen-contracts.mjs
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const run = spawnSync('go', ['test', '-count=1', './internal/webui', '-run', '^TestConsoleContractsAreGenerated$'], {
  cwd: repo,
  stdio: ['ignore', 'pipe', 'pipe'],
  encoding: 'utf8',
});
if (run.error) {
  console.error(`cannot run go to write the console's wire types (${run.error.message}): install Go (see go.mod) and try again`);
  process.exit(1);
}
if (run.status !== 0) {
  process.stderr.write(run.stdout + run.stderr);
  console.error('the console contracts were not generated from the Go projection states');
  process.exit(run.status ?? 1);
}
console.log('contracts ok: src/console/contracts/wire.gen.ts written from the Go states');
