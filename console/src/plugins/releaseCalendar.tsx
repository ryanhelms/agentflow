/** Plugin release-calendar: a panel with the next release windows and freezes. Example data. */
import { definePart, usePart, useStore } from '../sdk/core';
import type { ConfigApi } from '../sdk/config';
import { Flag, ListRow } from '../sdk/ui';
import { panelSeam } from '../console/part';

export function CalendarPanel() {
  const cfg = usePart<ConfigApi>('config');
  useStore(cfg.store);
  const d = cfg.model().defaultBranch().name;
  const rows: Array<[string, string, string]> = [['Thu 10 Dec', 'Release window', 'v0.70.0 from ' + d], ['Mon 21 Dec', 'Freeze starts', 'No promotions until 4 Jan'], ['Mon 4 Jan', 'Freeze ends', 'Promotions resume']];
  return (
    <div className="plugpanel">
      <div className="bar"><Flag tone="info">Plugin</Flag><span className="su">Panel from release-calendar. Example data.</span></div>
      <div className="rows">{rows.map((r) => <ListRow key={r[0]} lead={<Flag>{r[0]}</Flag>}><b>{r[1]}</b><span className="su">  {r[2]}</span></ListRow>)}</div>
    </div>
  );
}

export const releaseCalendar = definePart({
  id: 'plugin:release-calendar', title: 'release-calendar', version: '1.0.3', kind: 'plugin', source: 'plugin:release-calendar',
  desc: 'Panel with the next release windows and freezes.', requires: ['config', 'console'], implements: ['console.panel'],
  setup(ctx) {
    ctx.port.contribute(panelSeam, 'calendar', { id: 'calendar', name: 'Release calendar', order: 90, from: 'plugin release-calendar', Panel: CalendarPanel });
    return {};
  },
});
