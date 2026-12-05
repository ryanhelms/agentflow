import { usePart } from '../../../sdk/core';
import type { SettingsApi } from '../../screens/settings/part';
import { barView } from '../../screens/settings/view';
import { Said } from './use';

/** The bar at the bottom of the page: the unsaved changes with their checks, and the last save with its Undo. */
export function SettingsBar() {
  const settings = usePart<SettingsApi>('settings');
  const view = barView(settings.controller);
  const { draft, last } = view;
  return (
    <div id="settings-bar" className="st-bar" role="region" aria-label="Save settings" hidden={view.hidden} data-tone={view.tone}>
      <Said as="p" id="settings-storage" className="st-bar-note" tone="bad" text={view.storage} />
      <div id="settings-bar-draft" className="st-bar-row" hidden={!draft}>
        <p className="st-bar-facts">
          <Said as="strong" id="settings-bar-count" text={draft?.count ?? ''} /><Said id="settings-bar-removes" className="st-bar-removes" text={draft?.removes ?? ''} />
          <Said id="settings-bar-checks" className="st-bar-checks" text={draft?.checks ?? ''} tone={draft?.checksTone ?? ''} /><Said id="settings-bar-where" className="muted" text={draft?.where ?? ''} />
        </p>
        <div className="st-bar-actions">
          <button id="settings-discard" className="button secondary" type="button" disabled={draft?.discardDisabled} onClick={() => void settings.discard({})}>Discard</button>
          <button id="settings-review-open" className="button primary" type="button" disabled={draft?.reviewDisabled} onClick={() => void settings.review({})}>Review and save</button>
        </div>
      </div>
      <div id="settings-bar-last" className="st-bar-row st-bar-last" hidden={!last}>
        <p className="st-bar-facts">
          <Said id="settings-last-text" text={last?.text ?? ''} />
          <span id="settings-last-link" hidden={!last?.link}>{last?.link ? (last.link.url ? <a href={last.link.url} target="_blank" rel="noopener noreferrer">{last.link.label}</a> : <span>{last.link.label}</span>) : null}</span>
          <Said id="settings-undo-why" className="muted" text={last?.why ?? ''} tone={last?.whyTone ?? ''} />
        </p>
        <div className="st-bar-actions">
          <button id="settings-undo" className="button secondary small" type="button" hidden={!last?.undo} disabled={last?.undo?.disabled} aria-label={last?.undo?.label} onClick={() => void settings.undo({})}>{last?.undo?.text ?? 'Undo'}</button>
        </div>
      </div>
    </div>
  );
}
