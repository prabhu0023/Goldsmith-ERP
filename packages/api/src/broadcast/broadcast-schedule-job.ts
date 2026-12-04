/**
 * The scheduled run of a broadcast (EP-34-S10): the delayed job 'broadcast-schedule', one
 * occurrence per scheduled broadcast (run key: the BC code), due at its time (held to 09:00 when
 * that falls in WhatsApp quiet hours). It claims the broadcast by status under the row lock: only a
 * broadcast still 'scheduled' starts, so a run after a restart, a second run, or a cancelled
 * schedule starts nothing twice (S10 AC5). The start is startBroadcast with the System actor
 * "Scheduler": the audience is resolved at that moment and every Send check is repeated. A
 * broadcast that fails a check (nobody opted in, a piece sold, a template no longer approved) is
 * set to 'failed' and sends nothing; the check's sentence is logged against its code only.
 */
import { DomainError } from '@goldsmith/shared';
import type { JobDefinition } from '../jobs/job-definition.js';
import { NotFoundError } from '../pipeline/api-errors.js';
import { readBroadcastRow } from './broadcast-store.js';
import { BROADCAST_SCHEDULE_JOB, BROADCAST_SCHEDULE_MAX_ATTEMPTS } from './schedule-broadcast.js';
import { type ShowcaseLinkConfig, startBroadcast } from './start-broadcast.js';

export interface BroadcastScheduleDeps {
  link: ShowcaseLinkConfig;
  log?: (line: string) => void;
}

export function broadcastScheduleJob(deps: BroadcastScheduleDeps): JobDefinition {
  const log = deps.log ?? ((line: string) => console.log(line));
  return {
    name: BROADCAST_SCHEDULE_JOB,
    label: 'broadcast schedule',
    schedule: { kind: 'delay' },
    maxAttempts: BROADCAST_SCHEDULE_MAX_ATTEMPTS,
    async handler(tx, ctx) {
      const code = typeof ctx.payload.broadcastId === 'string' ? ctx.payload.broadcastId : null;
      if (code === null) return;
      let broadcast: Awaited<ReturnType<typeof readBroadcastRow>>;
      try {
        broadcast = await readBroadcastRow(tx.client, ctx.shop, code, true);
      } catch (err) {
        if (err instanceof NotFoundError) return;
        throw err;
      }
      if (broadcast.status !== 'scheduled') return;
      try {
        await startBroadcast(tx.client, ctx.shop, { broadcastId: code, actor: { kind: 'scheduler' }, now: ctx.now, link: deps.link });
        log(`[broadcast] ${code} started by the scheduler`);
      } catch (err) {
        if (!(err instanceof DomainError)) throw err;
        // Every check runs before startBroadcast writes, so the transaction is clean here.
        await tx.client.query(`update broadcasts set status = 'failed' where shop_id = $1 and id = $2`, [ctx.shop.shopId, broadcast.id]);
        log(`[broadcast] ${code} was not sent: ${err.message}`);
      }
    },
  };
}
