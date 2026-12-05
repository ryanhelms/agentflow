import { usePart, useStore } from '../../core';
import { IconButton } from '../../ui/atoms';
import type { DiagramApi } from '../part';

/** Zoom, fit and turn. Every button runs a command of the diagram part, so the same works from anywhere. */
export function DiagramControls({ phone }: { phone?: boolean }) {
  const api = usePart<DiagramApi>('diagram');
  const zoom = useStore(api.store, (s) => s.zoom);
  const wide = useStore(api.store, (s) => s.wide);
  return (
    <div className="grp" role="group" aria-label="Diagram view">
      <IconButton icon="minus" label="Zoom out" onClick={() => api.zoom({ factor: 1 / 1.2 })} />
      <span className="zv">{Math.round(zoom * 100)}%</span>
      <IconButton icon="plus" label="Zoom in" onClick={() => api.zoom({ factor: 1.2 })} />
      {phone
        ? <IconButton icon={wide ? 'shrink' : 'fit'} label={wide ? 'Show the working lanes' : 'Show the whole graph'} pressed={wide} onClick={() => api.toggleWide()} />
        : <IconButton icon="fit" label="Fit to screen" hotkey="F" onClick={() => api.fit()} />}
      <IconButton icon="axes" label="Turn the graph" tip="Turn the graph: left to right, or top to bottom" onClick={() => api.turn()} />
    </div>
  );
}
