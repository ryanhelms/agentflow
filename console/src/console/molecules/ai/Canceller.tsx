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
  /** Give every control an ID made from `id`: "-open", "-confirm", "-no", "-yes", "-status" and "-queued". */
  ids?: boolean;
}

/** onLeave puts keyboard focus on a place that stays when the controls go away. */
export function Canceller({ flow, names, onLeave, note = '' }: { flow: CancelFlow; names: CancelNames; onLeave(): void; /** A line under the question about what else the cancel drops. */ note?: string }) {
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
  const id = (part: string): string | undefined => (names.ids ? names.id + part : undefined);
  const message = target.can || own.step === 'failed' ? own.message : '';
  return (
    <div id={id('')} className="ai-cancel" ref={box} hidden={!target.can && own.step !== 'failed'}>
      {/* A cancel that was sent and stopped nothing can be sent again. */}
      <button id={id('-open')} className="button secondary small" type="button" ref={opener} hidden={!target.can || own.step === 'confirm' || own.step === 'sending' || own.step === 'sent'}
        onClick={() => { flow.open(); keep.current?.focus({ preventScroll: true }); }}>{own.step === 'late' ? 'Send the cancel again' : names.open}</button>
      <div id={id('-confirm')} className="ai-cancel-confirm" role="group" aria-labelledby={names.id + '-question'} aria-describedby={names.ids ? names.id + '-queued' : undefined} ref={confirm} hidden={!target.can || own.step !== 'confirm'}>
        <p id={names.id + '-question'}>{(own.again ? 'The first cancel has not stopped it. ' : '') + names.question}</p>
        {names.ids ? <p id={names.id + '-queued'} className="ai-cancel-queued" hidden={!note}>{note}</p> : null}
        <div className="ai-cancel-actions">
          <button id={id('-no')} className="button secondary small" type="button" ref={keep} onClick={() => { flow.keep(); opener.current?.focus({ preventScroll: true }); }}>{names.keep}</button>
          <button id={id('-yes')} className="button secondary small ai-danger" type="button" onClick={() => { const sent = flow.confirm(); onLeave(); void sent; }}>{names.yes}</button>
        </div>
      </div>
      <p id={id('-status')} className="ai-cancel-status" role="status" aria-live="polite" hidden={!message} data-state={own.step === 'failed' ? 'bad' : ''}>{message}</p>
    </div>
  );
}
