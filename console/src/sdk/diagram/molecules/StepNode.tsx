import { useRef } from 'react';
import { Handle, Position, type Node, type NodeProps } from '@xyflow/react';
import { cx } from '../../ui/cx';
import { Glyph } from '../../ui/atoms';
import { Mark } from '../atoms/Mark';
import { useRetrigger } from '../atoms/retrigger';

export type StepData = {
  title: string;
  over?: string;
  sub?: string;
  subTone?: 'ok' | 'warn';
  mark?: 'changed' | 'warn' | 'bad';
  selected?: boolean;
  /** A wire ends here. */
  used?: boolean;
  /** Changes when a pulse arrives. */
  hot?: number;
  /** Changes when a drop was refused. */
  deny?: number;
  movable?: boolean;
  moveTip?: string;
  dragging?: boolean;
  label?: string;
};

/** One step of the flow. A React Flow node: 132 by 56, title, the event over it and the lens line under it. */
export function StepNode({ id, data }: NodeProps<Node<StepData>>) {
  const ref = useRef<HTMLButtonElement>(null);
  useRetrigger(ref, 'data-land', data.hot);
  useRetrigger(ref, 'data-deny', data.deny);
  return (
    <button ref={ref} type="button" className={cx('node', data.selected && 'sel', data.used && 'used', data.dragging && 'drag')} data-id={id} aria-label={data.label || data.title} aria-pressed={!!data.selected}>
      <Handle type="target" position={Position.Left} isConnectable={false} />
      <Handle type="source" position={Position.Right} isConnectable={false} />
      {data.over ? <span className="ev">{data.over}</span> : null}
      <span className="ti">{data.title}</span>
      <span className={cx('sb', data.subTone === 'ok' && 'fx', data.subTone === 'warn' && 'wr')}>{data.sub}</span>
      <Mark kind={data.mark} />
      {data.movable ? <span className="grip" data-tip={data.moveTip}><Glyph name="grip" size={10} /></span> : null}
    </button>
  );
}
