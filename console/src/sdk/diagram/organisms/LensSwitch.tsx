import { useCatalog, usePart, useStore } from '../../core';
import { OptionSelect } from '../../ui/atoms';
import { SegSwitch } from '../../ui/molecules';
import type { DiagramApi } from '../part';

/**
 * Chooses the lens: what the line under each node says. The list is the seam `diagram.lens`, so a
 * lens that a plugin adds shows up here the moment the plugin starts.
 */
export function LensSwitch() {
  const api = usePart<DiagramApi>('diagram');
  useCatalog();
  const lens = useStore(api.store, (s) => s.lens);
  const list = api.lenses();
  if (!list.length) return null;
  return <SegSwitch label="Lens" value={lens} options={list.map((l) => ({ value: l.id, label: l.name, title: l.from ? 'From ' + l.from : undefined }))} onChange={(v) => api.setLens({ lens: v })} />;
}
