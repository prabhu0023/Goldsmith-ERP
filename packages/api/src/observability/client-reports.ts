/**
 * Client error reports and client timings (EP-37-S3 client half, S7, S8). Who reported comes from
 * the session, never the input: service `portal` for a karigar and `web` otherwise, the session's
 * role, and the release from config.
 *
 * - createClientErrorReport writes one `error_report` line (S3 AC2, AC3). The logger redacts the
 *   message and stack like every line, and the line carries no name or phone.
 * - createClientTiming stores one client_timings row. A live event's delivery time is measured
 *   against the server's publish time (outbox_events.published_at), with the client's clock
 *   corrected by the report's own offset (server now minus sentAt), so a skewed device clock does
 *   not move the figure (S7 AC1). An event whose seq is not a published one, or whose delivery
 *   is longer than the live replay window (no real delivery can be: the event is no longer sent
 *   after it), is answered ok and not stored. No event content is stored (S7 AC5).
 *   Trust: both client times come from the signed-in session, so a crafted report can still move
 *   the live figures within that bound; see docs/setup/observability.md.
 *
 * Neither is audited (AUDIT_EXEMPT_OPERATIONS) or extends the session.
 */
import type { contract, RoleId } from '@goldsmith/shared';
import { LIVE_REPLAY_WINDOW_MS } from '../live/live-channel.js';
import type { Handler, Handlers } from '../pipeline/registry.js';
import { ERROR_REPORT_KIND } from './error-reporter.js';
import type { Logger } from './logger.js';
export interface ClientReportDeps {
  logger: Logger;
  /** The deployed release (RELEASE_VERSION). */
  release: string;
}
export const clientService = (role: RoleId): 'web' | 'portal' => (role === 'karigar' ? 'portal' : 'web');
export function createClientReportHandlers({ logger, release }: ClientReportDeps): Handlers<typeof contract> {
  const createClientErrorReport: Handler<typeof contract.createClientErrorReport> = async (_tx, ctx, input) => {
    logger.line({
      kind: ERROR_REPORT_KIND,
      service: clientService(ctx.by.role),
      operation: 'createClientErrorReport',
      actorId: ctx.by.id,
      role: ctx.by.role,
      release,
      outcome: 'error',
      routeId: input.routeId,
      source: input.source,
      message: input.message,
      stack: input.stack,
    });
    return { ok: true };
  };
  const createClientTiming: Handler<typeof contract.createClientTiming> = async (tx, ctx, { timing }) => {
    const shopId = ctx.shop.shopId;
    const service = clientService(ctx.by.role);
    if (timing.type === 'live_event') {
      const { rows } = await tx.client.query<{ published_at: Date }>(
        'select published_at from outbox_events where shop_id = $1 and live_seq = $2 and published_at is not null',
        [shopId, timing.seq],
      );
      const published = rows[0]?.published_at;
      if (!published) return { ok: true };
      const offsetMs = ctx.at.getTime() - Date.parse(timing.sentAt);
      const arrivalMs = Date.parse(timing.receivedAt) + offsetMs;
      const valueMs = Math.max(0, Math.round(arrivalMs - published.getTime()));
      if (!(valueMs <= LIVE_REPLAY_WINDOW_MS)) return { ok: true };
      await tx.client.query(
        `insert into client_timings (shop_id, at, type, service, role, event_name, seq, value_ms, catch_up)
         values ($1, $2, 'live_event', $3, $4, $5, $6, $7, $8)`,
        [shopId, ctx.at, service, ctx.by.role, timing.eventName, timing.seq, valueMs, timing.catchUp],
      );
      return { ok: true };
    }
    await tx.client.query(
      `insert into client_timings (shop_id, at, type, service, role, route_id, value_ms, device_type)
       values ($1, $2, 'screen_load', $3, $4, $5, $6, $7)`,
      [shopId, ctx.at, service, ctx.by.role, timing.routeId, timing.loadMs, timing.deviceType],
    );
    return { ok: true };
  };
  return { createClientErrorReport, createClientTiming };
}
