/**
 * Cancel, asked once more: the steps of one cancel request, without its component. The reader
 * opens the question, keeps the work running or confirms; the request is sent once, and when
 * nothing stopped within a few seconds the cancel can be sent again.
 */
import { shown } from '../../text/untrusted';
import { Observed } from '../observed';
import { cancelForm } from './delegate-model';

/** What Cancel would stop now: the session or the compare the request names, and whether it can be cancelled. */
export interface CancelTarget { id: string; can: boolean }
export type CancelStep = '' | 'confirm' | 'sending' | 'sent' | 'late' | 'failed';
/** again: a first cancel was sent and stopped nothing. */
export interface CancelState { id: string; step: CancelStep; message: string; again: boolean }
export interface CancelWords { sending: string; sent: string; /** Said when a sent cancel stopped nothing. */ late?: string }
export interface CancelOptions {
  /** Send the cancel of this session or compare. It answers with no data. */
  send(id: string): Promise<void>;
  announce(message: string): void;
  /** How long "Cancel sent" stands before the page offers to send it again. */
  retryAfter?: number;
}

const NONE: CancelState = { id: '', step: '', message: '', again: false };
const LATE = 'Nothing has stopped yet. You can send the cancel again.';

export class CancelFlow extends Observed {
  private target: CancelTarget = { id: '', can: false };
  private mine: CancelState = NONE;
  private timer = 0;

  constructor(private readonly words: CancelWords, private readonly options: CancelOptions) { super(); }

  /** What Cancel would stop now. A cancel of another item is forgotten, so Cancel is offered afresh there; one being sent is kept. */
  aim(next: CancelTarget): void {
    this.target = next;
    if (this.mine.id !== next.id && this.mine.step !== 'sending') this.mine = NONE;
  }
  get aimed(): CancelTarget { return this.target; }
  /** The step of the cancel of what is aimed at. */
  get own(): CancelState { return this.mine.id === this.target.id ? this.mine : NONE; }

  /** Open the question. */
  open(): void {
    if (!this.target.can) return;
    const again = this.mine.id === this.target.id && (this.mine.step === 'late' || this.mine.again);
    this.mine = { id: this.target.id, step: 'confirm', message: '', again };
    this.changed();
  }
  /** Keep the work running. */
  keep(): void {
    this.mine = this.mine.again ? { id: this.mine.id, step: 'late', message: this.words.late ?? LATE, again: false } : NONE;
    this.changed();
  }
  /** The reader looked away: the question closes, and a cancel that stopped nothing is still remembered. */
  close(): void {
    if (this.mine.step === 'confirm') this.mine = { id: this.mine.id, step: '', message: '', again: this.mine.again };
  }
  /** What was aimed at is gone: nothing is left to send again. */
  forget(): void {
    window.clearTimeout(this.timer);
    this.mine = NONE;
  }
  /** Send the cancel. Only an ID of a known form is sent. */
  async confirm(): Promise<void> {
    const id = this.target.id;
    if (!this.target.can || !cancelForm.test(id)) return;
    this.mine = { id, step: 'sending', message: this.words.sending, again: false };
    this.changed();
    try {
      await this.options.send(id);
      const sent: CancelState = { id, step: 'sent', message: this.words.sent, again: false };
      this.mine = sent;
      this.options.announce('Cancel sent.');
      window.clearTimeout(this.timer);
      this.timer = window.setTimeout(() => {
        // aim() forgets a sent cancel when the reader opens another item; Cancel is then offered afresh there.
        if (this.mine !== sent) return;
        // What was aimed at stopped by itself, or cannot be cancelled any longer: nothing is offered again.
        if (this.target.id !== id || !this.target.can) { this.mine = NONE; return; }
        this.mine = { id, step: 'late', message: this.words.late ?? LATE, again: false };
        // The status line is a live region: it says this once. The announcer would say it again.
        this.changed();
      }, this.options.retryAfter ?? 10000);
    } catch (error) {
      const why = error instanceof Error ? shown(error.message, 200) : '';
      this.mine = { id, step: 'failed', message: 'The cancel was not sent. ' + (why || 'The console did not say why.'), again: false };
      this.options.announce(this.mine.message);
    }
    this.changed();
  }
  stop(): void { window.clearTimeout(this.timer); }
}
