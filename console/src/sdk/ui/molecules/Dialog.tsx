import { useEffect, useRef, type ReactNode } from 'react';
import { Text } from '@agentflow/design-components/atoms';
import { Modal } from '@agentflow/design-components/organisms';
import { cx } from '../cx';

/**
 * A dialog on the design system's Modal. It adds what every console dialog needs: one line under
 * the title, focus on the first control when it opens, and focus back where it was when it closes.
 */
export function Dialog({ id, title, sub, width = 560, onClose, footer, children, tall, flush }: {
  id: string;
  title: string;
  sub?: ReactNode;
  width?: number;
  onClose: () => void;
  footer?: ReactNode;
  children: ReactNode;
  /** A fixed tall body with its own scrolling regions. */
  tall?: boolean;
  /** No padding: the content brings its own columns. */
  flush?: boolean;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const last = document.activeElement as HTMLElement | null;
    const modal = ref.current?.closest('.modal') as HTMLElement | null;
    if (modal) modal.setAttribute('aria-label', title);
    const f = (ref.current?.querySelector('[data-autofocus]') || ref.current?.querySelector('button:not(:disabled),input:not(:disabled),select:not(:disabled)') || modal?.querySelector('.modal-foot .btn-primary')) as HTMLElement | null;
    f?.focus();
    return () => { if (last && last.isConnected) last.focus(); };
  }, [title]);
  return (
    <Modal open onClose={onClose} width={width} footer={footer}
      title={<span className="af-dtitle">{title}{sub ? <Text as="span" variant="small" tone="muted" className="af-dsub">{sub}</Text> : null}</span>}>
      <div ref={ref} className={cx('af-dialog', tall && 'is-tall', flush && 'is-flush')} data-dialog={id}>{children}</div>
    </Modal>
  );
}
