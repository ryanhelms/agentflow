import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { usePart } from '../../../sdk/core';
import type { Mode } from '../../screens/settings/model';
import type { SettingsApi } from '../../screens/settings/part';
import { reviewView, type ChangeView } from '../../screens/settings/view';
import { Diagnostics, Said } from './use';

const MODES: readonly { readonly mode: Mode; readonly title: string; readonly note: string }[] = [
  { mode: 'draft', title: 'A draft pull request', note: "The team reviews the change. This worktree's file is not touched." },
  { mode: 'worktree', title: 'A file change in this worktree', note: 'Agentflow writes .agentflow/config.yml here. You commit it with your task.' },
  { mode: 'direct', title: 'A change on the default branch', note: "Applied at once through the repository's publication rules." },
];

/** A unified diff, one element per line so a line's kind can be styled. */
function Diff({ text }: { text: string }) {
  return <>{text.split('\n').map((line, index) => {
    const kind = line.startsWith('+++') || line.startsWith('---') ? 'file' : line.startsWith('@@') ? 'hunk' : line.startsWith('+') ? 'add' : line.startsWith('-') ? 'remove' : undefined;
    return <span key={index} data-line={kind}>{line + '\n'}</span>;
  })}</>;
}

/** A field of the publication: it keeps what the reader types and reports it trimmed, at most `limit` characters. */
function Trimmed({ id, value, limit, placeholder, maxLength, onValue }: { id: string; value: string; limit: number; placeholder?: string; maxLength?: number; onValue(value: string): void }) {
  const [typed, setTyped] = useState(value);
  if (typed.trim().slice(0, limit) !== value) setTyped(value);
  return <input type="text" id={id} autoComplete="off" maxLength={maxLength} placeholder={placeholder} value={typed} onChange={() => undefined}
    onInput={(event: FormEvent<HTMLInputElement>) => { const next = event.currentTarget.value; setTyped(next); onValue(next.trim().slice(0, limit)); }} />;
}

/** The review before a save or an undo: every change, what else it changes, where the repository half goes, and the confirmations. */
export function SettingsReview() {
  const settings = usePart<SettingsApi>('settings');
  const c = settings.controller;
  const dialog = useRef<HTMLDialogElement>(null);
  const title = useRef<HTMLHeadingElement>(null);
  // The dialog follows the controller. Each opening moves focus to the title.
  const opened = useRef(0);
  useLayoutEffect(() => {
    const node = dialog.current;
    if (!node) return;
    if (c.reviewOpen && !node.open) node.showModal();
    else if (!c.reviewOpen && node.open) node.close();
    if (c.reviewOpen && opened.current !== c.reviewSerial) { opened.current = c.reviewSerial; title.current?.focus(); }
  });
  // A closed dialog is not drawn from the draft: nothing reads it.
  const view = c.reviewOpen ? reviewView(c) : null;
  const item = (change: ChangeView) => (
    <li className="st-change" key={change.key} data-loosens={change.loosens ? 'true' : undefined}>
      {change.id ? <>
        <div className="st-change-head"><strong>{change.name}</strong><code className="st-id">{change.id}</code><span className="tag">{change.tag}</span>{change.loosens ? <span className="tag st-loosens">Loosens policy</span> : null}</div>
        <p className="st-change-values"><span className="removed">{change.before}</span><span className="st-arrow" aria-label="changes to"> → </span><span className={change.taken ? 'gone' : 'added'}>{change.after}</span></p>
        {change.note ? <p className="st-change-note">{change.note}</p> : null}
      </> : <strong>{change.name}</strong>}
      {change.ticks.map((tick) => (
        <label className="st-tick" key={tick.id}><input type="checkbox" data-confirm={tick.id} checked={c.ticks.has(tick.id)} onChange={(event) => c.tick(tick.id, event.currentTarget.checked)} /><span>{'I confirm: ' + tick.message}</span></label>
      ))}
    </li>
  );
  return (
    <dialog id="settings-review" className="st-review" aria-labelledby="settings-review-title" ref={dialog} onClose={() => c.reviewClosed()}>
      <form id="settings-review-form" noValidate onSubmit={(event) => event.preventDefault()}>
        <div className="section-heading"><h2 id="settings-review-title" tabIndex={-1} ref={title}>{view?.title ?? 'Review and save'}</h2><Said id="settings-review-count" className="tag" text={view?.count ?? ''} /></div>
        <p id="settings-review-status" className={'notice' + (view?.bad ? ' error' : '')} role="status" aria-live="polite" hidden={!view?.status}>{view?.status}</p>
        <section aria-labelledby="settings-review-changes-title">
          <h3 id="settings-review-changes-title">Changes</h3>
          <ul id="settings-review-changes" className="st-changes">{view?.changes.map(item)}</ul>
        </section>
        <section id="settings-review-removals-section" aria-labelledby="settings-review-removals-title" hidden={!view?.removals.length}>
          <h3 id="settings-review-removals-title">{view?.removalsTitle}</h3>
          <p id="settings-review-removals-why" className="st-change-note">{view?.removalsWhy}</p>
          <ul id="settings-review-removals" className="st-changes">{view?.removals.map(item)}</ul>
        </section>
        <section id="settings-review-effects-section" aria-labelledby="settings-review-effects-title" hidden={!view?.effects.length}>
          <h3 id="settings-review-effects-title">Other settings this changes</h3>
          <ul id="settings-review-effects" className="st-changes">{view?.effects.map((effect) => <li className="st-change" key={effect.id}><strong>{effect.name}</strong><p className="st-change-note">{effect.note}</p></li>)}</ul>
        </section>
        <section id="settings-review-repo" aria-labelledby="settings-review-repo-title" hidden={!view?.repo.shown}>
          <h3 id="settings-review-repo-title">Repository changes</h3>
          <fieldset id="settings-review-modes" className="st-modes" hidden={!view?.repo.modesShown}>
            <legend>Save repository changes as</legend>
            {MODES.map(({ mode, title: name, note }) => (
              <label key={mode}><input type="radio" name="settings-mode" value={mode} checked={(view?.repo.mode ?? 'draft') === mode} disabled={view?.repo.locked || (mode === 'worktree' && view?.repo.worktreeLocked)}
                onChange={(event) => { if (event.currentTarget.checked) c.target({ mode }); }} /><span><strong>{name}</strong><small>{note}</small></span></label>
            ))}
            <Said as="p" id="settings-mode-protected" className="muted" text={view?.repo.protectedNote ?? ''} />
          </fieldset>
          <div id="settings-review-publication" className="fields" hidden={!view?.repo.publicationShown}>
            <label>PR and commit title<Trimmed id="settings-review-commit" value={c.repo.title} limit={64} maxLength={64} placeholder={view?.repo.titleHint} onValue={(next) => c.target({ title: next })} /></label>
            <label>Task reference (optional)<Trimmed id="settings-review-task" value={c.repo.task} limit={200} onValue={(next) => c.target({ task: next })} /></label>
          </div>
          <Said as="p" id="settings-review-destination" className="st-destination" text={view?.repo.destination ?? ''} />
          <details id="settings-review-diff" open hidden={!view?.repo.diff}><summary>Repository file diff</summary><pre id="settings-review-diff-text" className="brief st-diff" tabIndex={0} aria-label="Diff of .agentflow/config.yml"><Diff text={view?.repo.diff ?? ''} /></pre></details>
        </section>
        <p id="settings-review-personal" className="muted st-personal" hidden={!view?.personal}>Personal settings are saved to ~/.agentflow/config.yml on this computer. The file's contents are never shown here.</p>
        <Diagnostics id="settings-review-diagnostics" items={view?.diagnostics ?? []} />
        <Said as="p" id="settings-review-removes" className="st-confirm" text={view?.removes ?? ''} />
        <p id="settings-review-confirm" className="st-confirm" role="status" aria-live="polite" hidden={!view?.confirm}>{view?.confirm}</p>
        <div className="actions">
          <button id="settings-save" className="button primary" type="button" aria-describedby="settings-review-removes" disabled={!view || view.save.disabled} hidden={view?.save.hidden} onClick={() => void settings.save({})}>{view?.save.text ?? 'Save'}</button>
          <button id="settings-undo-skip" className="button primary" type="button" hidden={!view?.skipShown} onClick={() => void settings.undo({ skipConflicts: true })}>Undo the other settings</button>
          <button id="settings-review-close" className="button secondary" type="button" onClick={() => { c.closeReview(); }}>Back to settings</button>
          <Said id="settings-save-why" className="muted" text={view?.why ?? ''} />
        </div>
      </form>
    </dialog>
  );
}
