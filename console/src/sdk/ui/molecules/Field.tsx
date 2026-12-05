import { useEffect, useRef, type ReactNode } from 'react';
import { cx } from '../cx';
import { IconButton } from '../atoms/IconButton';

export interface FieldProps {
  /** The setting's key. Tests, "jump to" and the flash use it. */
  path: string;
  label: string;
  /** Flags after the label: Required, Loosens policy, Plugin. */
  flags?: ReactNode;
  /** The value differs from the saved one. */
  edited?: boolean;
  onRevert?: () => void;
  /** A control that sits on the label row (a switch). */
  inline?: ReactNode;
  extra?: ReactNode;
  /** The control, under the label. */
  children?: ReactNode;
  help?: ReactNode;
  error?: string;
  /** The dotted path as it is written in the file. A click copies it. */
  pathText?: string;
  file?: string;
  /** "saved", "default" or "was X". */
  state?: string;
  onCopyPath?: () => void;
  /** Change this number to scroll the field into view, flash it and focus its control. */
  flash?: number;
  readOnly?: boolean;
}

/**
 * One setting, the same in every panel and every file: label and flags, the control, one line of
 * help, the error if save would refuse it, then where it lives and how it differs from the saved file.
 */
export function Field({ path, label, flags, edited, onRevert, inline, extra, children, help, error, pathText, file, state, onCopyPath, flash, readOnly }: FieldProps) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!flash || !el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    el.classList.remove('flash');
    void el.offsetWidth;
    el.classList.add('flash');
    const c = el.querySelector('input,select,button.sw') as HTMLElement | null;
    if (c && !readOnly) c.focus({ preventScroll: true });
  }, [flash, readOnly]);
  return (
    <div ref={ref} className={cx('field af-field', edited && 'edited')} data-p={path}>
      <div className="fl">
        <span className="field-label lb">{label}</span>
        {flags}
        <span className="grow" />
        {edited && !readOnly && onRevert ? <IconButton small icon="revert" label="Revert to saved" onClick={onRevert} /> : null}
        {extra}
        {inline}
      </div>
      {children}
      {help ? <div className="field-msg fh">{help}</div> : null}
      {error ? <div className="field-msg fe" role="alert">{error}</div> : null}
      {pathText ? (
        <div className="fp">
          <button type="button" data-tip="Copy path" onClick={onCopyPath}>{pathText}</button>
          {file ? <span>{file}</span> : null}
          {state ? <span>{state}</span> : null}
        </div>
      ) : null}
    </div>
  );
}
