import { useLayoutEffect, useState } from 'react';
import { flushSync } from 'react-dom';

/** What a component observes: a controller that counts its changes. */
export interface Observable {
  readonly version: number;
  subscribe(listener: (deferred: boolean) => void): () => void;
}

/**
 * Draw again whenever the controller changes. A change the reader made is drawn at once, so the
 * page is current when the handler returns; a change React itself started is drawn with its
 * next pass.
 */
export function useObserved(subject: Observable): number {
  const [version, setVersion] = useState(subject.version);
  useLayoutEffect(() => {
    setVersion(subject.version);
    return subject.subscribe((deferred) => {
      if (deferred) setVersion(subject.version);
      else flushSync(() => setVersion(subject.version));
    });
  }, [subject]);
  return version;
}
