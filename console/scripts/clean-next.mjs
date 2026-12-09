// Empties ../internal/webui/next before the embedded build, except .gitkeep, the one tracked
// file that keeps the go:embed folder present on a fresh clone (the build itself is output and
// is never committed).
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const next = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', 'internal', 'webui', 'next');
mkdirSync(next, { recursive: true });
for (const name of readdirSync(next)) {
  if (name !== '.gitkeep') rmSync(join(next, name), { recursive: true, force: true });
}
