/** Helpers for the EP-37 alert tests: an alert route on the test database with a stub mailbox. */
import type pg from 'pg';
import { StubEmailSender } from '../../../src/notifications/email-sender.js';
import { type AlertRoute, createAlertRoute } from '../../../src/observability/alerts/alert-route.js';
import type { Clock } from '../../../src/pipeline/server-clock.js';
import type { TestShop } from '../../db/db-test-helpers.js';
import { captureLogger, type LogCapture } from '../log-capture.js';

export const ALERT_EMAIL = 'dev.alerts@example.com';

export interface TestRoute {
  route: AlertRoute;
  mails: StubEmailSender;
  capture: LogCapture;
}

export function testRoute(pool: pg.Pool, clock: Clock, opts: { alertEmail?: string | null; groupMinutes?: number } = {}): TestRoute {
  const mails = new StubEmailSender(() => {});
  const capture = captureLogger();
  const route = createAlertRoute({
    pool,
    email: mails,
    alertEmail: opts.alertEmail === null ? undefined : (opts.alertEmail ?? ALERT_EMAIL),
    logger: capture.logger,
    clock,
    groupMinutes: opts.groupMinutes ?? 60,
    environment: 'development',
  });
  return { route, mails, capture };
}

export interface AlertDbRow {
  code: string;
  kind: string;
  subject: string;
  severity: string;
  message: string;
  error_code: string | null;
  ref: string | null;
  count: number;
  group_key: string;
  first_at: Date;
  last_at: Date;
  status: string;
  acknowledged_by: string | null;
  acknowledged_at: Date | null;
  resolved_at: Date | null;
  last_sent_at: Date | null;
  send_count: number;
}

/** The shop's alerts, oldest first. */
export async function alertsOf(pool: pg.Pool, shop: Pick<TestShop, 'shopId'>, kind?: string): Promise<AlertDbRow[]> {
  const { rows } = await pool.query<AlertDbRow>(
    `select code, kind, subject, severity, message, error_code, ref, count, group_key, first_at, last_at, status,
            acknowledged_by, acknowledged_at, resolved_at, last_sent_at, send_count
       from ops_alerts where shop_id = $1 and ($2::text is null or kind = $2) order by first_at, code`,
    [shop.shopId, kind ?? null],
  );
  return rows;
}

/** Backdate the shop, so schedule checks treat it as existing before the test's clock. */
export async function backdateShop(pool: pg.Pool, shop: Pick<TestShop, 'shopId'>, at = '2026-01-01T00:00:00Z'): Promise<void> {
  await pool.query('update shops set created_at = $2 where id = $1', [shop.shopId, new Date(at)]);
}
