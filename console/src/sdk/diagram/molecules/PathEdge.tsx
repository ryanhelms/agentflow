import { useEffect, useRef } from 'react';
import type { Edge, EdgeProps } from '@xyflow/react';
import { cx } from '../../ui/cx';
import { reducedMotion } from '../atoms/retrigger';

export type PathData = {
  d: string;
  /** A walk-through is running: the path is dashed and moving. */
  sim?: boolean;
  /** The square where the flow forks off its base lane. */
  dot?: { x: number; y: number };
  /** Markers where the path crosses a lane without stopping. */
  ways?: { x: number; y: number; text: string; end?: boolean }[];
  pulse?: { n: number; ms: number } | null;
  onArrive?: () => void;
};

/** One stretch of the task's path. A React Flow edge. A pulse travels along it and reports when it arrives. */
export function PathEdge({ data }: EdgeProps<Edge<PathData>>) {
  const path = useRef<SVGPathElement>(null);
  const dot = useRef<SVGRectElement>(null);
  const arrive = useRef(data?.onArrive);
  arrive.current = data?.onArrive;
  const n = data?.pulse?.n, ms = data?.pulse?.ms || 700;
  useEffect(() => {
    const p = path.current, d = dot.current;
    if (!n || !p || !d) return;
    if (reducedMotion() || !p.getTotalLength) { arrive.current?.(); return; }
    const len = p.getTotalLength(), t0 = performance.now();
    let raf = 0;
    d.style.display = 'block';
    const frame = (now: number) => {
      const t = Math.min(1, (now - t0) / ms), e = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2, at = p.getPointAtLength(len * e);
      d.setAttribute('transform', `translate(${at.x.toFixed(1)},${at.y.toFixed(1)})`);
      if (t < 1) raf = requestAnimationFrame(frame);
      else { d.style.display = 'none'; arrive.current?.(); }
    };
    raf = requestAnimationFrame(frame);
    return () => { cancelAnimationFrame(raf); d.style.display = 'none'; };
  }, [n, ms]);
  if (!data) return null;
  return (
    <g>
      <path ref={path} className={cx('pseg', data.sim && 'sim')} d={data.d} />
      {data.dot ? <rect className="forkdot" x={data.dot.x - 4} y={data.dot.y - 4} width={8} height={8} /> : null}
      {(data.ways || []).map((w, i) => (
        <g key={i}>
          <rect className="way" x={w.x - 4} y={w.y - 4} width={8} height={8} />
          <text className="wayt" x={w.end ? w.x - 10 : w.x + 10} y={w.y - 7} textAnchor={w.end ? 'end' : undefined}>{w.text}</text>
        </g>
      ))}
      <rect ref={dot} className="pulse" width={7} height={7} x={-3.5} y={-3.5} style={{ display: 'none' }} />
    </g>
  );
}
