import type { CSSProperties } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { cx } from '../../ui/cx';
import { Glyph } from '../../ui/atoms';

export type LaneData = {
  lane: string;
  title: string;
  note?: string;
  locked?: boolean;
  dashed?: boolean;
  vert: boolean;
  /** Distance of the lane's line from the band's edge. */
  line: number;
  /** Where the label sits, from the band's corner. */
  lab: { x: number; y: number };
  selected?: boolean;
  /** A node is being dragged and this lane would accept it. */
  ok?: boolean;
  /** The dragged node is over this lane. */
  over?: boolean;
  label?: string;
};

/** A lane: a band, its line and its label. A React Flow node that sits under the others. Only the label takes clicks. */
export function LaneNode({ data }: NodeProps<Node<LaneData>>) {
  const line: CSSProperties = data.vert ? { left: data.line, top: 0, bottom: 0 } : { top: data.line, left: 0, right: 0 };
  return (
    <div className={cx('lane', data.vert && 'v', data.ok && 'ok', data.over && 'over')}>
      <Handle type="source" position={Position.Left} isConnectable={false} />
      <i className={cx('lane-l', data.dashed && 'work')} style={line} />
      <button type="button" className={cx('lanelab', data.vert && 'v', data.selected && 'sel')} data-id={data.lane} aria-label={data.label || data.title} aria-pressed={!!data.selected} style={{ transform: `translate(${data.lab.x}px,${data.lab.y}px)` }}>
        <b>{data.title}</b>
        <span>{data.note}{data.locked ? <Glyph name="lock" size={10} /> : null}</span>
      </button>
    </div>
  );
}
