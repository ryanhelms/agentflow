import type { Node, NodeProps } from '@xyflow/react';
import { Eyebrow } from '@agentflow/design-components/atoms';
import { cx } from '../../ui/cx';

export type BayData = {
  title: string;
  vert: boolean;
  /** The bus line that wires run along: start, and length. */
  bus: { x: number; y: number; len: number };
  lab: { x: number; y: number };
};

/** The bay under the lanes: its title and the bus line. Decoration only. */
export function BayNode({ data }: NodeProps<Node<BayData>>) {
  return (
    <div className={cx('bay', data.vert && 'v')}>
      <i className="lane-l" style={data.vert ? { left: data.bus.x, top: data.bus.y, height: data.bus.len } : { left: data.bus.x, top: data.bus.y, width: data.bus.len }} />
      <span className="baylab" style={{ transform: `translate(${data.lab.x}px,${data.lab.y}px)` }}><Eyebrow>{data.title}</Eyebrow></span>
    </div>
  );
}
