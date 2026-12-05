import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { cx } from '../../ui/cx';
import { Mark } from '../atoms/Mark';

export type SocketData = {
  title: string;
  value: string;
  off?: boolean;
  mark?: 'changed' | 'warn' | 'bad';
  selected?: boolean;
  used?: boolean;
  label?: string;
};

/** A socket in the bay: what the steps plug into. A dashed, empty socket is turned off. */
export function SocketNode({ id, data }: NodeProps<Node<SocketData>>) {
  return (
    <button type="button" className={cx('sock', data.off && 'off', data.selected && 'sel', data.used && 'used')} data-id={id} aria-label={data.label || data.title} aria-pressed={!!data.selected}>
      <Handle type="source" position={Position.Top} isConnectable={false} />
      <span className="rl">{data.title}</span>
      <span className="pv"><i>{data.value}</i></span>
      <Mark kind={data.mark} />
    </button>
  );
}
