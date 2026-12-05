/** Links to related things: a step's providers, a provider's steps, the branches of a flow. Two lines each. */
export interface UseItem { key: string; a: string; b: string; onClick: () => void }

export function UsesList({ items, label }: { items: UseItem[]; label?: string }) {
  return (
    <div className="uses" role="list" aria-label={label}>
      {items.map((u) => (
        <button key={u.key} type="button" role="listitem" onClick={u.onClick}>
          <b>{u.a}</b>
          <span>{u.b}</span>
        </button>
      ))}
    </div>
  );
}
