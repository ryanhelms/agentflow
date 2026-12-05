import { useEffect, useRef, useState } from 'react';
import { usePart, useStore } from '../../sdk/core';
import type { AssistantApi, Msg } from '../../sdk/assistant';
import { fmt } from '../../sdk/config';
import { Flag, Glyph, IconButton, OptionSelect, Spinner } from '../../sdk/ui';
import { cx } from '../../sdk/ui/cx';
import { Button } from '@agentflow/design-components/atoms';
import type { ConsoleApi } from '../part';

function Proposal({ m }: { m: Extract<Msg, { kind: 'proposal' }> }) {
  const as = usePart<AssistantApi>('assistant'), con = usePart<ConsoleApi>('console');
  const ro = useStore(con.store, (s) => s.ro);
  return (
    <div className={cx('prop', m.state)}>
      <div className="ph2"><span>Proposed change</span><span className="grow" />{m.p.loose ? <Flag tone="warn">Loosens policy</Flag> : null}</div>
      {m.p.lines.map((l, i) => (
        <div key={i} className="pl"><span className="su">{l.file}  </span>{l.key}  {l.from != null ? <span className="del">{fmt(l.from)}</span> : null} <span className="add">{fmt(l.to)}</span></div>
      ))}
      <div className="pa">
        {m.state === 'open' ? (
          <>
            <Button size="sm" variant="primary" disabled={ro} onClick={() => as.apply({ id: m.id })}>Apply to draft</Button>
            <Button size="sm" onClick={() => as.dismiss({ id: m.id })}>Dismiss</Button>
            {ro ? <span className="su">Editing needs a tablet or larger.</span> : null}
          </>
        ) : m.state === 'applied' ? (
          <>
            <Glyph name="check" size={12} /><span>In the draft. Not saved yet.</span>
            <Button variant="link" onClick={() => as.takeBack({ id: m.id })}>Undo</Button>
            <Button variant="link" onClick={() => con.open({ dialog: 'save' })}>Review and save</Button>
          </>
        ) : <span className="su">{m.state === 'undone' ? 'Taken out of the draft.' : 'Dismissed.'}</span>}
      </div>
    </div>
  );
}

/** The assistant: harness and model pickers, the conversation, suggestions and the prompt. */
export function AssistantPanel() {
  const as = usePart<AssistantApi>('assistant');
  const con = usePart<ConsoleApi>('console');
  const st = useStore(as.store);
  useStore(con.store, (s) => s.sel);
  const [q, setQ] = useState('');
  const log = useRef<HTMLDivElement>(null);
  const h = as.harnesses().find((x) => x.id === st.harness) || as.harnesses()[0];
  useEffect(() => { const l = log.current; if (l) l.scrollTop = l.scrollHeight; }, [st.msgs]);
  const send = (text: string) => { if (!text.trim() || st.busy) return; setQ(''); void as.ask({ text }); };
  return (
    <div className="chat" id="chat">
      <div className="hd">
        <div className="rowc">
          <OptionSelect small label="Harness" value={st.harness} options={as.harnesses().map((x) => ({ v: x.id, l: x.name }))} onChange={(v) => as.setHarness({ harness: v })} />
          <OptionSelect small label="Model" value={st.model} options={h ? h.models : []} onChange={(v) => as.setHarness({ harness: st.harness, model: v })} />
        </div>
        <div className="ctx">Reads repository settings and your effective autonomy. Never your personal file.</div>
      </div>
      <div className="log" ref={log} aria-live="polite">
        {st.msgs.map((m) => {
          if (m.kind === 'user') return <div key={m.id} className="msg u">{m.text}</div>;
          if (m.kind === 'bot') return <div key={m.id} className={cx('msg', m.streaming && 'caret')}>{m.text}</div>;
          if (m.kind === 'tool') return <div key={m.id} className="tool">{m.done ? <span className="ok"><Glyph name="check" size={11} /></span> : <Spinner />}<span>{m.text}</span></div>;
          if (m.kind === 'links') return <div key={m.id} className="links">{m.links.map((l) => <button key={l.label} type="button" className="sug" onClick={() => as.follow(l.calls)}>{l.label}</button>)}</div>;
          return <Proposal key={m.id} m={m} />;
        })}
      </div>
      <div className="sugs">
        {as.suggestions().map((t) => <button key={t} type="button" className="sug" disabled={st.busy} onClick={() => send(t)}>{t}</button>)}
      </div>
      <form className="ask" onSubmit={(e) => { e.preventDefault(); send(q); }}>
        <input id="chatin" className="input" type="text" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Describe a change, or ask about this repository" aria-label="Message the assistant" autoComplete="off" />
        <IconButton icon="send" label="Send" type="submit" disabled={st.busy || !q.trim()} />
      </form>
    </div>
  );
}
