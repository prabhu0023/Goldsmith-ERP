/**
 * A token sender for the EP-25 tests: it keeps every message, digits included, so a test can type
 * the token the owner would read on his phone. `failNext()` makes the next send fail.
 */
import type { ShopContext } from '../../src/db/shop-context.js';
import type { EditTokenMessage, EditTokenSender, EditTokenSendResult } from '../../src/edits/index.js';

export class FakeEditTokenSender implements EditTokenSender {
  readonly sent: EditTokenMessage[] = [];
  private failures = 0;

  async send(_shop: ShopContext, message: EditTokenMessage): Promise<EditTokenSendResult> {
    this.sent.push({ ...message });
    if (this.failures > 0) {
      this.failures -= 1;
      return { status: 'failed', messageId: null };
    }
    return { status: 'sent', messageId: `WA-2026-${String(this.sent.length).padStart(5, '0')}` };
  }

  failNext(): void {
    this.failures += 1;
  }

  /** The digits of the latest token sent for the edit. */
  digitsFor(editCode: string): string {
    const last = this.sent.filter((m) => m.editCode === editCode).at(-1);
    if (!last) throw new Error(`no token was sent for ${editCode}`);
    return last.digits;
  }

  /** Every token digits sent so far. */
  allDigits(): string[] {
    return this.sent.map((m) => m.digits);
  }
}
