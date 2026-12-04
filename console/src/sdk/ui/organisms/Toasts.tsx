import type { CSSProperties } from 'react';
import { Button } from '@agentflow/design-components/atoms';
import { Toast } from '@agentflow/design-components/molecules';
import { usePart, useSdk, useStore } from '../../core';
import type { UiApi } from '../part';

/**
 * The notices. An organism: it reads the ui part's state and runs a notice's action as a command
 * on the bus. The row itself is the design system's Toast.
 */
export function Toasts() {
  const sdk = useSdk();
  const ui = usePart<UiApi>('ui');
  const toasts = useStore(ui.store, (s) => s.toasts);
  return (
    <div className="toaster af-toasts" aria-live="polite">
      {toasts.map((x) => (
        <div key={x.id} className="af-toast" style={{ '--af-toast-ms': x.ms + 'ms' } as CSSProperties}>
          <Toast tone={x.tone === 'neutral' ? 'info' : x.tone} title={x.text} onDismiss={() => ui.dismiss({ id: x.id })}
            detail={x.action ? <Button variant="link" onClick={() => { const a = x.action!; try { sdk.port('ui').request(a.command, a.input); } catch { /* the part that handles it stopped */ } }}>{x.action.label}</Button> : undefined} />
        </div>
      ))}
    </div>
  );
}
