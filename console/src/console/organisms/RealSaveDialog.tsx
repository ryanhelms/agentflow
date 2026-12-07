import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { unstaged } from '../screens/flow/unstaged';
import { usePart, useStore } from '../../sdk/core';
import type { RealConfig } from '../../sdk/config/real';
import type { HostApi } from '../host';
import { approvalExplanation, outbound } from '../live/overview';
import { Dialog } from '../../sdk/ui';
import { Button } from '@agentflow/design-components/atoms';

interface Intent { path: string; content: string; base_digest: string; title: string; task_ref: string; draft: boolean }
interface Change { role?: string; path?: string; before?: unknown; after?: unknown }
interface Review { intent: Intent; data: { approval?: string; publishable?: boolean; before?: string; after?: string; note?: string; warning?: string; ci?: string; destination?: string; reason?: string; changes?: Change[]; policy?: { action?: string; level?: string; source?: string }; request?: { expires_at?: string }; plan?: { diff?: string; warning?: string; changes?: Change[] } } }
interface Receipt { state?: string; branch?: string; url?: string; ci?: string; warning?: string }
const storageKey = 'agentflow.drafts:' + new URL('./', location.href).pathname;
function stored() { try { return JSON.parse(localStorage.getItem(storageKey) || '{}') as { title?: string; task?: string; delivery?: string }; } catch { return {}; } }

/** Review one exact repository-file candidate before asking the daemon to publish it. */
export function RealSaveDialog({ real, close }: { real: RealConfig; close: () => void }) {
  const host = usePart<HostApi>('daemon'), state = useStore(real.store);
  const paths = Object.keys(state.drafts);
  const [path, setPath] = useState(paths[0] || '');
  const [title, setTitle] = useState(() => stored().title ?? 'chore: update agentflow settings');
  const [task, setTask] = useState(() => stored().task ?? '');
  const [delivery, setDelivery] = useState(() => stored().delivery === 'draft' ? 'draft' : 'apply');
  const [busy, setBusy] = useState(false), [message, setMessage] = useState('');
  const [review, setReview] = useState<Review | null>(null), [receipt, setReceipt] = useState<Receipt | null>(null);
  // What the last publication carried, so the receipt says what was published and not only that it was.
  const [sent, setSent] = useState<{ path: string; title: string; task: string } | null>(null);
  const reviewTitle = useRef<HTMLHeadingElement>(null), sequence = useRef(0);
  const receiptNode = useRef<HTMLDivElement>(null);
  const publishing = useRef(false);
  const file = state.files.find((f) => f.path === path), draft = state.drafts[path];
  const stale = !!draft && draft.base_digest !== file?.digest;
  useEffect(() => { real.activate(); }, [real]);
  const reviewCurrent = !!review && draft?.content === review.intent.content && draft.base_digest === review.intent.base_digest && file?.digest === review.intent.base_digest;
  const invalidate = () => { sequence.current++; setReview(null); setReceipt(null); setMessage(''); };
  // Focus moves in the commit that draws the review or the receipt, not in a later task: a reader, or a
  // check, that sees the new text then also finds the focus on it.
  useLayoutEffect(() => { if (review) reviewTitle.current?.focus(); }, [review]);
  useLayoutEffect(() => { if (receipt) receiptNode.current?.focus(); }, [receipt]);
  useEffect(() => {
    const hold = (event: Event) => { if (publishing.current) { event.preventDefault(); setMessage('A publication is in progress. Resync after it finishes.'); } };
    window.addEventListener('agentflow-before-config-reload', hold);
    return () => window.removeEventListener('agentflow-before-config-reload', hold);
  }, []);
  useEffect(() => {
    try { const saved = JSON.parse(localStorage.getItem(storageKey) || '{}'); if (saved.root === state.root) localStorage.setItem(storageKey, JSON.stringify({ ...saved, title, task, delivery })); }
    catch { setMessage('Could not save these choices in this browser.'); }
  }, [state.root, title, task, delivery]);
  const preview = async () => {
    if (!file?.editable || !draft || stale || !title.trim() || state.status !== 'ready' || state.busy || busy) return;
    const intent: Intent = { path, ...draft, title: title.trim(), task_ref: task.trim(), draft: delivery === 'draft' }, current = ++sequence.current;
    setBusy(true); setMessage('Validating the candidate…'); setReview(null);
    try {
      const data = await host.request<Review['data']>('api/preview', intent), actual = real.store.get();
      if (current === sequence.current && actual.drafts[intent.path]?.content === intent.content && actual.drafts[intent.path]?.base_digest === intent.base_digest && actual.files.find((f) => f.path === intent.path)?.digest === intent.base_digest) { setReview({ intent, data }); setMessage(''); }
      else if (current === sequence.current) setMessage('The draft or checkout changed. Preview it again.');
    }
    catch (error) { if (current === sequence.current) setMessage(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  };
  const publish = async () => {
    if (!review?.data.approval || !reviewCurrent || review.data.publishable === false || busy || publishing.current || state.busy || stale) return;
    const current = review; publishing.current = true; real.setPublishing(true); setBusy(true); setMessage('Publishing the reviewed change…');
    try { const result = await host.request<Receipt>('api/publish', { ...current.intent, approval: current.data.approval }); real.published(current.intent.path, current.intent.content); unstaged.clearFile(current.intent.path); setReview(null); setSent({ path: current.intent.path, title: current.intent.title, task: current.intent.task_ref || '' }); setReceipt(result); setMessage(''); }
    catch (error) { setReview(null); setMessage((error instanceof Error ? error.message : String(error)) + ' Preview the current candidate again before retrying.'); }
    finally { publishing.current = false; real.setPublishing(false); setBusy(false); }
  };
  const patch = review?.data.plan?.diff || '';
  const download = () => { const url = URL.createObjectURL(new Blob([patch], { type: 'text/x-diff;charset=utf-8' })); const link = document.createElement('a'); link.href = url; link.download = 'agentflow-config.patch'; link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000); };
  return <Dialog id="save" title="Review and save" onClose={() => { if (!busy && !publishing.current) close(); }} width={700} tall footer={<div className="dfoot"><span /><div className="r"><Button onClick={close} disabled={busy}>Close</Button>{review ? <><Button id="back-to-edit" disabled={busy} onClick={() => { invalidate(); document.getElementById('commit-title')?.focus(); }}>Back to edit</Button><Button variant="primary" id="publish" disabled={busy || state.busy || stale || !reviewCurrent || !review.data.approval || review.data.publishable === false} onClick={() => void publish()}>{review.intent.draft ? 'Confirm and open draft PR' : 'Confirm and apply'}</Button></> : !receipt ? <Button variant="primary" id="preview" disabled={busy || state.busy || state.status !== 'ready' || stale || !draft || !title.trim()} onClick={() => void preview()}>Preview change</Button> : null}</div></div>}>
    <div className="dscroll real-save">
      {!paths.length && !receipt ? <p>No repository file changes are staged.</p> : null}
      {!receipt ? <><label>Configuration file<select id="file" value={path} disabled={busy} onChange={(e) => { invalidate(); setPath(e.target.value); }}>{paths.map((p) => <option key={p} value={p}>{p}</option>)}</select></label>
        <label>PR and commit title<input id="commit-title" value={title} maxLength={64} disabled={busy} onChange={(e) => { invalidate(); setTitle(e.target.value); }} /></label>
        <label>Task reference (optional)<input id="task-ref" value={task} disabled={busy} onChange={(e) => { invalidate(); setTask(e.target.value); }} /></label>
        <label>Delivery<select id="delivery" value={delivery} disabled={busy} onChange={(e) => { invalidate(); setDelivery(e.target.value); }}><option value="apply">Apply to default branch</option><option value="draft">Open a draft pull request</option></select></label>
        {stale ? <p role="alert">The checkout changed. Recover or discard this draft before previewing.</p> : null}</> : null}
      <p id="edit-message" role="status">{message || state.error}</p>
      {review ? <section id="review"><h2 id="review-title" tabIndex={-1} ref={reviewTitle}>Review change</h2><p>{review.intent.path} · {review.intent.title}{review.intent.task_ref ? ' · ' + review.intent.task_ref : ''}{review.data.destination ? ' · ' + review.data.destination : ''}</p>
        {[review.data.note, review.data.ci, review.data.warning, approvalExplanation(review.data), review.data.plan?.warning].filter(Boolean).map((v, i) => <p key={i}>{v}</p>)}
        {!reviewCurrent ? <p role="alert">The draft or checkout changed. Preview it again.</p> : null}
        {review.data.policy ? <p><a href="#autonomy">Inspect autonomy settings</a></p> : null}
        <h3>Effective setting changes</h3><div id="change-list">{(review.data.changes || review.data.plan?.changes || []).map((change, index) => <p key={index}><strong>{[change.role, change.path].filter(Boolean).join(' / ')}</strong> Current · {JSON.stringify(change.before) ?? 'Unset'} Proposed · {JSON.stringify(change.after) ?? 'Unset'}</p>)}</div>
        {patch ? <details open><summary>Source patch</summary><pre id="patch-text">{patch}</pre><Button id="download-patch" size="sm" onClick={download}>Download patch</Button></details> : null}
        <details><summary>Compare source</summary><h3>Current</h3><pre id="before">{review.data.before ?? file?.content ?? ''}</pre><h3>Proposed</h3><pre id="after">{review.data.after ?? review.intent.content}</pre></details>
      </section> : null}
      {receipt ? <div id="published" role="status" tabIndex={-1} ref={receiptNode}><h2>{receipt.state || 'Submitted'}</h2>{sent ? <p id="published-what">{sent.path} · {sent.title}{sent.task ? ' · ' + sent.task : ''}</p> : null}{receipt.branch || outbound(receipt.url) ? <p>{receipt.branch ? 'Branch ' + receipt.branch : ''}{outbound(receipt.url) ? <>{receipt.branch ? ' · ' : ''}<a href={outbound(receipt.url)} target="_blank" rel="noopener noreferrer">View pull request</a></> : null}</p> : null}{receipt.ci ? <p>{receipt.ci}</p> : null}{receipt.warning ? <p>{receipt.warning}</p> : null}</div> : null}
    </div>
  </Dialog>;
}
