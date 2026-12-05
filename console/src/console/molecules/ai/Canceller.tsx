/**
 * Cancel, asked once more. Focus lands on the choice that changes nothing, and never stays on a
 * control that went away.
 */
import { useLayoutEffect, useRef } from 'react';
import type { CancelFlow } from '../../screens/ai/cancel';
import { useObserved } from '../useObserved';

export interface CancelNames {
  /** The ID the question's own ID is made from. */
  id: string;
  open: string;
  question: string;
  keep: string;
  yes: string;
}

/** onLeave puts keyboard focus on a place that stays when the controls go away. */
export function Canceller({ flow, names, onLeave }: { flow: CancelFlow; names: CancelNames; onLeave(): void }) {
  useObserved(flow);
  const box = useRef<HTMLDivElement>(null), opener = useRef<HTMLButtonElement>(null), confirm = useRef<HTMLDivElement>(null), keep = useRef<HTMLButtonElement>(null);
  const target = flow.aimed, own = flow.own;
  // A control that goes away must not take keyboard focus with it.
  const active = typeof document === 'undefined' ? null : document.activeElement;
  const held = useRef(false);
  held.current = Boolean(active && (confirm.current?.contains(active) || active === opener.current));
  useLayoutEffect(() => {
    const now = document.activeElement;
    if (held.current && (!box.current?.contains(now) || now?.closest('[hidden]'))) onLeave();
  });
  const message = target.can || own.step === 'failed' ? own.message : '';
  return (
    <div className="ai-cancel" ref={box} hidden={!target.can && own.step !== 'failed'}>
      {/* A cancel that was sent and stopped nothing can be sent again. */}
      <button className="button secondary small" type="button" ref={opener} hidden={!target.can || own.step === 'confirm' || own.step === 'sending' || own.step === 'sent'}
        onClick={() => { flow.open(); keep.current?.focus({ preventScroll: true }); }}>{own.step === 'late' ? 'Send the cancel again' : names.open}</button>
      <div className="ai-cancel-confirm" role="group" aria-labelledby={names.id + '-question'} ref={confirm} hidden={!target.can || own.step !== 'confirm'}>
        <p id={names.id + '-question'}>{(own.again ? 'The first cancel has not stopped it. ' : '') + names.question}</p>
        <div className="ai-cancel-actions">
          <button className="button secondary small" type="button" ref={keep} onClick={() => { flow.keep(); opener.current?.focus({ preventScroll: true }); }}>{names.keep}</button>
          <button className="button secondary small ai-danger" type="button" onClick={() => { const sent = flow.confirm(); onLeave(); void sent; }}>{names.yes}</button>
        </div>
      </div>
      <p className="ai-cancel-status" role="status" aria-live="polite" hidden={!message} data-state={own.step === 'failed' ? 'bad' : ''}>{message}</p>
    </div>
  );
}
