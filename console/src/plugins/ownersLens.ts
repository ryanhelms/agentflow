/** Plugin owners-lens: who owns the paths each step touches, read from CODEOWNERS. Example data. */
import { definePart } from '../sdk/core';
import { lensSeam } from '../sdk/diagram';

const OWNERS: Record<string, string> = { start: '@platform', commit: 'anyone', pr: '@platform', checks: '@ci-team', merge: '@platform', release: '@release-team', stg: '@sre', prod: '@sre' };

export const ownersLens = definePart({
  id: 'plugin:owners-lens', title: 'owners-lens', version: '0.2.0', kind: 'plugin', source: 'plugin:owners-lens',
  desc: 'Lens that shows who owns the paths each step touches.', requires: ['diagram'], implements: ['diagram.lens'],
  setup(ctx) {
    ctx.port.contribute(lensSeam, 'owners', { id: 'owners', name: 'Owners', from: 'plugin owners-lens', line: (id: string) => (OWNERS[id] ? { text: OWNERS[id] } : null) });
    return {};
  },
});
