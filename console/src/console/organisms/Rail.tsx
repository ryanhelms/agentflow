import { useCatalog, useHasPart, usePart, useStore } from '../../sdk/core';
import { Glyph, type UiApi } from '../../sdk/ui';
import type { ConsoleApi, RailAttention, ScreenItem } from '../part';

const useNothing = (): RailAttention | null => null;

/** One page on the rail, with the count of what needs attention there. */
function RailEntry({ screen: v, index, current }: { screen: ScreenItem; index: number; current: boolean }) {
  const con = usePart<ConsoleApi>('console');
  // A screen keeps its hook for as long as it is registered, so the same hook runs on every draw of this entry.
  const attention = (v.useAttention ?? useNothing)();
  const said = attention?.label;
  return (
    <>
      {v.group && index ? <span className="rule" aria-hidden="true" /> : null}
      <button type="button" data-view={v.id} aria-label={v.name + (said ?? '')} data-tip={v.name} data-key={String(index + 1)} aria-current={current ? 'page' : undefined} onClick={() => con.go({ view: v.id })}>
        <Glyph name={v.icon} size={18} />
        <span className="lbl">{v.name}</span>
        {attention && said !== undefined ? <><span id={v.id + '-nav-count'} className="cnt" hidden={!attention.n}>{attention.n || ''}</span><span id={v.id + '-nav-label'} className="sr-only">{said}</span></>
          : attention?.n ? <span className="cnt" key={attention.n}>{attention.n}</span> : null}
      </button>
    </>
  );
}

/** The pages, then the assistant, theme and help. Icons only: the name of each is its label and its tip. */
export function Rail() {
  const con = usePart<ConsoleApi>('console'), ui = usePart<UiApi>('ui');
  // The entries are what the console.screen seam holds.
  useCatalog();
  const view = useStore(con.store, (s) => s.view);
  const right = useStore(con.store, (s) => s.right), focus = useStore(con.store, (s) => s.focus);
  const assistant = useHasPart('assistant');
  // the AI sessions page has no docks, so no assistant panel
  const docks = view !== 'ai';
  const chat = docks && right.open && right.tab === 'assistant' && !focus;
  return (
    <nav className="rail" id="rail" aria-label="Pages">
      {con.screens().map((v, i) => <RailEntry key={v.id} screen={v} index={i} current={view === v.id} />)}
      <span className="sp" />
      {assistant ? (
        <button type="button" id="railchat" aria-label="Assistant" data-tip={docks ? 'Assistant' : 'The assistant is in the side panel of the other pages'} data-key={docks ? 'A' : undefined} aria-pressed={chat} disabled={!docks} onClick={() => { const opening = !chat; con.toggleTab({ side: 'right', tab: 'assistant' }); if (opening) setTimeout(() => document.getElementById('chatin')?.focus(), 60); }}>
          <Glyph name="chat" size={18} /><span className="lbl">Assistant</span>
        </button>
      ) : null}
      <button type="button" aria-label="Switch light and dark" data-tip="Switch light and dark" onClick={() => ui.toggleTheme()}><Glyph name="theme" size={18} /></button>
      <button type="button" aria-label="Keyboard and pointer help" data-tip="Help" data-key="?" onClick={() => con.open({ dialog: 'help' })}><Glyph name="help" size={18} /></button>
    </nav>
  );
}
