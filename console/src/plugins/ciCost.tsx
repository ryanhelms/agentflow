/** Plugin ci-cost: a Cost lens and a CI cost panel. Example of a code plugin that plugs into two seams. */
import { definePart, usePart, useStore } from '../sdk/core';
import { COST, type ConfigApi } from '../sdk/config';
import { lensSeam } from '../sdk/diagram';
import { Flag } from '../sdk/ui';
import { panelSeam } from '../console/part';

export function CostPanel() {
  const cfg = usePart<ConfigApi>('config');
  useStore(cfg.store);
  const js = cfg.model().jobs();
  const typical = (n: number) => Math.round(n * 0.45);
  const total = js.reduce((a, j) => a + typical(j.timeout), 0);
  return (
    <div className="plugpanel">
      <div className="bar"><Flag tone="info">Plugin</Flag><span className="su">Panel from ci-cost. Example data.</span></div>
      <table className="tbl">
        <thead><tr><th>Job</th><th>Stage</th><th>Typical minutes</th><th>Limit</th></tr></thead>
        <tbody>
          {js.map((j) => <tr key={j.name}><td className="mono">{j.name}</td><td className="mono">{j.stage + 1}</td><td className="mono">{typical(j.timeout)}</td><td className="mono">{j.timeout}</td></tr>)}
          <tr><td><b>Each pull request</b></td><td /><td className="mono"><b>{total}</b></td><td /></tr>
        </tbody>
      </table>
    </div>
  );
}

export const ciCost = definePart({
  id: 'plugin:ci-cost', title: 'ci-cost', version: '0.8.4', kind: 'plugin', source: 'plugin:ci-cost',
  desc: 'Shows CI minutes for each step and job.', requires: ['config', 'diagram', 'console'],
  implements: ['diagram.lens', 'console.panel'],
  setup(ctx) {
    ctx.port.contribute(lensSeam, 'cost', { id: 'cost', name: 'Cost', from: 'plugin ci-cost', line: (id: string) => (id in COST ? { text: COST[id] ? `about ${COST[id]} CI min` : 'no CI time' } : null) });
    ctx.port.contribute(panelSeam, 'cost', { id: 'cost', name: 'CI cost', order: 80, from: 'plugin ci-cost', Panel: CostPanel });
    return {};
  },
});
