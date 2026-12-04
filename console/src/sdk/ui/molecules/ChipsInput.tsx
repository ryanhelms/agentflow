import { useRef, useState } from 'react';
import { Glyph } from '../atoms/Glyph';
import { Menu } from './Menu';

/** A list of short values. Enter or a comma adds one, Backspace on an empty field removes the last, and known values are offered. */
export function ChipsInput({ value, onChange, label, suggestions, disabled }: {
  value: string[];
  onChange: (v: string[]) => void;
  label: string;
  suggestions?: () => string[];
  disabled?: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [fresh, setFresh] = useState(-1);
  const add = (raw: string) => {
    const v = raw.trim().replace(/,$/, '');
    setText('');
    if (!v || value.includes(v)) return;
    setFresh(value.length);
    onChange([...value, v]);
  };
  const q = text.trim().toLowerCase();
  const offers = open && suggestions ? suggestions().filter((s) => !value.includes(s) && s.toLowerCase().includes(q)) : [];
  return (
    <div ref={box} className="chips" onClick={(e) => { if (e.target === box.current) input.current?.focus(); }}>
      {value.map((v, i) => (
        <span key={v} className={i === fresh ? 'af-token is-new' : 'af-token'}>
          {v}
          {disabled ? null : <button type="button" aria-label={'Remove ' + v} onClick={() => { setFresh(-1); onChange(value.filter((x) => x !== v)); }}><Glyph name="x" size={10} /></button>}
        </span>
      ))}
      <input ref={input} type="text" aria-label={'Add to ' + label} disabled={disabled} autoComplete="off" spellCheck={false} value={text} placeholder={value.length ? '' : disabled ? 'none' : 'Add'}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onChange={(e) => { setText(e.target.value); setOpen(true); }}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ',') { e.preventDefault(); add(text); }
          else if (e.key === 'Backspace' && !text && value.length) { setFresh(-1); onChange(value.slice(0, -1)); }
        }} />
      {open && offers.length > 0 ? <Menu anchor={box.current} match label={'Add to ' + label} onClose={() => setOpen(false)} items={offers.map((s) => ({ label: s, run: () => { add(s); input.current?.focus(); setOpen(true); }, keep: true }))} /> : null}
    </div>
  );
}
