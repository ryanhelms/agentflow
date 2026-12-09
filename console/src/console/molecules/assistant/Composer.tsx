import { useLayoutEffect, useRef, type KeyboardEvent } from 'react';
import { Button } from '@agentflow/design-components/atoms';
import { Glyph, IconButton } from '../../../sdk/ui/atoms';

/**
 * Where the person writes. Enter sends, Shift+Enter starts a new line. While a turn runs the
 * field waits and Stop takes the place of Send.
 */
export function Composer({ value, onChange, onSend, onStop, running, stopping }: {
  value: string; onChange: (v: string) => void; onSend: () => void; onStop: () => void; running: boolean; stopping: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  // the field grows with its text, up to six lines, then scrolls
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(el.scrollHeight, 132) + 'px';
  }, [value]);
  const key = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
    e.preventDefault();
    if (!running && value.trim()) onSend();
  };
  return (
    <form className="as-compose" onSubmit={(e) => { e.preventDefault(); if (!running && value.trim()) onSend(); }}>
      <div className="as-field">
        <textarea ref={ref} id="chatin" rows={1} value={value} disabled={running} placeholder={running ? 'The assistant is working…' : 'Ask about this repository'}
          aria-label="Message the assistant" aria-describedby="chathint" autoComplete="off" spellCheck onChange={(e) => onChange(e.target.value)} onKeyDown={key} />
        {running ? (
          <Button size="sm" type="button" className="as-stop" disabled={stopping} onClick={onStop}><Glyph name="stop" size={11} />{stopping ? 'Stopping…' : 'Stop'}</Button>
        ) : (
          <IconButton icon="send" label="Send" type="submit" disabled={!value.trim()} />
        )}
      </div>
      <p id="chathint" className="as-hint"><span className="kbd">Enter</span> to send, <span className="kbd">Shift</span> <span className="kbd">Enter</span> for a new line</p>
    </form>
  );
}
