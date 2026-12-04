/** A key on the keyboard, shown next to what it does. */
export function KeyHint({ keys, children }: { keys: string; children: string }) {
  return (
    <div className="keyhint">
      <span className="kbd">{keys}</span>
      <span>{children}</span>
    </div>
  );
}
