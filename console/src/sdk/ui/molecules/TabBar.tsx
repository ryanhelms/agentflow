import { cx } from '../cx';

export interface TabItem {
  id: string;
  label: string;
  count?: number | string;
  /** hot: something new to look at. bad: something blocks. */
  tone?: 'hot' | 'bad';
}

/**
 * Tabs of a dock. Same classes as the design system's Tabs. The console needs each tab to carry its
 * id (for the command palette, saved layouts and tests) and a count that bumps when it changes,
 * which the design system's Tabs component does not offer.
 */
export function TabBar({ id, items, value, onChange, label }: { id?: string; items: TabItem[]; value: string; onChange: (id: string) => void; label: string }) {
  return (
    <div id={id} className="tabs af-tabs" role="tablist" aria-label={label}>
      {items.map((t) => (
        <button key={t.id} type="button" role="tab" data-id={t.id} aria-selected={t.id === value} className={cx('tab', t.id === value && 'is-active')} onClick={() => onChange(t.id)}>
          {t.label}
          {t.count != null && t.count !== 0 && t.count !== '' ? <span key={String(t.count)} className={cx('tab-count n', t.tone === 'hot' && 'hot', t.tone === 'bad' && 'badn')}>{t.count}</span> : null}
        </button>
      ))}
    </div>
  );
}
