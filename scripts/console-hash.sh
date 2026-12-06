#!/usr/bin/env bash
# Prints one hash of everything the embedded console build depends on: console/ (sources, lock
# file, scripts; not node_modules, dist or generated files), the design-system packages it
# installs, and the Go files that define the wire contracts. `make console-if-needed` compares it
# with the hash stored beside the build to skip a rebuild that cannot change anything.
set -euo pipefail
cd "$(dirname "$0")/.."
{
  find console plugins/design-system/vendor internal/webui -type f \
    -not -path 'console/node_modules/*' -not -path 'console/dist/*' \
    -not -path 'internal/webui/next/*' -not -path 'internal/webui/testdata/*' \
    -not -name '*.gen.ts' \
    \( -path 'console/*' -o -path 'plugins/*' -o -name '*.go' \) -print0
} | LC_ALL=C sort -z | xargs -0 shasum -a 256 | shasum -a 256 | cut -d' ' -f1
