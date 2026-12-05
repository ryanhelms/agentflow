import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { Edge, EdgeProps } from '@xyflow/react';
import { cx } from '../../ui/cx';

export type WireData = {
  d: string;
  /** The wire belongs to the selection, not only to the pointer. */
  hot?: boolean;
};

/** A wire from a socket to a node it serves. A React Flow edge that draws itself in, from the socket to the node. */
export function WireEdge({ data }: EdgeProps<Edge<WireData>>) {
  const ref = useRef<SVGPathElement>(null);
  const [drawn, setDrawn] = useState(false);
  useLayoutEffect(() => {
    const p = ref.current;
    if (p && p.getTotalLength) p.style.setProperty('--len', String(Math.ceil(p.getTotalLength())));
  }, [data?.d]);
  // one frame with the wire hidden, then the stylesheet's transition draws it
  useEffect(() => {
    const raf = requestAnimationFrame(() => setDrawn(true));
    return () => cancelAnimationFrame(raf);
  }, []);
  if (!data) return null;
  return <path ref={ref} className={cx('wire', drawn && 'in', data.hot && 'hotw')} d={data.d} />;
}
