/**
 * Marks the record of an account email sent or failed (EP-11-S12 AC6, FR-11-17). It wraps the
 * account mailer: the email goes out as before, after the commit and not awaited by the
 * operation, and its notification row is then set to sent (with the time) or failed (with the
 * redacted error, no address or link). There is no retry: the link exists only in memory, so the
 * remedy is a new link (docs/followups.md).
 */
import type pg from 'pg';
import type { AccountMailer } from '../auth/account-mail.js';
import { redactErrorText } from '../jobs/redact-error-text.js';
import type { Clock } from '../pipeline/server-clock.js';

export function recordingAccountMailer(pool: pg.Pool, inner: AccountMailer, clock: Clock): AccountMailer {
  const mark = (shopId: string, id: string, status: 'sent' | 'failed', error: string | null) =>
    pool.query(
      `update notifications
          set status = $3, sent_at = case when $3 = 'sent' then $4::timestamptz else sent_at end, attempts = attempts + 1,
              last_error = $5
        where shop_id = $1 and id = $2 and status = 'queued'`,
      [shopId, id, status, clock.now(), error],
    );
  return {
    async send(mail) {
      const { shopId, notificationId } = mail;
      try {
        await inner.send(mail);
      } catch (err) {
        if (shopId && notificationId) await mark(shopId, notificationId, 'failed', redactErrorText(err));
        throw err;
      }
      if (shopId && notificationId) await mark(shopId, notificationId, 'sent', null);
    },
  };
}
