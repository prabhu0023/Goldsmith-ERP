/**
 * Create Order copy and job (EP-19-S2, S3, S4): owner or staff send work to a karigar. In one
 * transaction the inputs are checked, the pool lock is taken, then the karigar row (lock order:
 * pool, then karigar, EP-18-S5), the order copy and its job in `sent` are written, the gold is
 * issued from the pool (EP-18-S3), the reference images are attached and the audit entry and the
 * live event are recorded. A refusal anywhere rolls all of it back. The allowance is copied from
 * the karigar at send (decision 1a). No weight is pre-filled from a design (BR-19-8, D9).
 *
 * With `leadId` and `lineNo` the send is also the make route of that lead line (EP-30-S5, S2, S9):
 * the lead row is locked first (lock order: lead, pool, karigar), the order copy stores the lead and
 * line, the line is routed to the new job, the lead state is settled and `line_routed_make` is audited.
 * The karigar's reads never carry the lead.
 */
import { randomUUID } from 'node:crypto';
import {
  assertCanRoute,
  type contract,
  DomainError,
  JOB_MESSAGES,
  LEAD_ROUTE_MESSAGES,
  REFERENCE_MESSAGES,
  shopDate,
  shopDateTime,
} from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { nextCode } from '../db/codes.js';
import { updateVersioned } from '../db/versioned.js';
import { attach } from '../files/attachments.js';
import { readableFile } from '../files/file-access.js';
import type { FileLog } from '../files/store-file.js';
import { assertKarigarActive } from '../karigars/active-check.js';
import { type LeadRow, leadRouteFacts, loadLead } from '../leads/lead-store.js';
import { auditLineRoute, settleLeadState } from '../leads/settle-lead-state.js';
import { NotFoundError, ValidationError } from '../pipeline/api-errors.js';
import type { Handler } from '../pipeline/registry.js';
import { lockPool } from '../pool/lock-pool.js';
import { postIssue } from '../pool/post-issue.js';
import { assertActiveReferences } from '../reference/reference-store.js';
import { emitJobChanged } from './job-store.js';

export function createCreateOrderCopyAndJob(log: FileLog): Handler<typeof contract.createOrderCopyAndJob> {
  return async (tx, ctx, input) => {
    // 1. The inputs, before any lock.
    const title = input.title.trim();
    const brief = input.brief.trim();
    if (title === '') throw new ValidationError('title', JOB_MESSAGES.titleRequired);
    if (brief === '') throw new ValidationError('brief', JOB_MESSAGES.briefRequired);
    if (input.qty < 1) throw new ValidationError('qty', JOB_MESSAGES.qtyRequired);
    if (input.targetGrossG <= 0) throw new ValidationError('targetGrossG', JOB_MESSAGES.targetGrossRequired);
    if (input.targetNetG <= 0) throw new ValidationError('targetNetG', JOB_MESSAGES.targetNetRequired);
    if (input.targetNetG > input.targetGrossG) throw new ValidationError('targetNetG', JOB_MESSAGES.netAboveGross);
    if (input.karigarId === '') throw new ValidationError('karigarId', JOB_MESSAGES.pickKarigar);
    if (input.dueDate < shopDate(ctx.at.getTime())) throw new ValidationError('dueDate', JOB_MESSAGES.dueDatePast);

    // 1b. A lead line (EP-30-S5): both fields or neither; the lead lock comes before the pool lock.
    if ((input.leadId === undefined) !== (input.lineNo === undefined)) {
      throw new ValidationError('lineNo', LEAD_ROUTE_MESSAGES.sayWhichLine);
    }
    let leadLine: { lead: LeadRow; lineId: string; lineVersion: number; lineNo: number } | null = null;
    if (input.leadId !== undefined && input.lineNo !== undefined) {
      const lead = await loadLead(tx.client, ctx.shop, input.leadId, true);
      assertCanRoute(lead.state);
      const line = (
        await tx.client.query<{ id: string; version: number; route_kind: string | null }>(
          'select id, version, route_kind from lead_items where shop_id = $1 and lead_id = $2 and position = $3 for update',
          [ctx.shop.shopId, lead.id, input.lineNo],
        )
      ).rows[0];
      if (!line) throw new NotFoundError('Lead line', `${lead.code} #${input.lineNo}`);
      if (line.route_kind !== null) throw new DomainError(LEAD_ROUTE_MESSAGES.alreadyRouted);
      // A lead is sold from stock or made, not both: refuse a lead that already has stock lines and no make line.
      const facts = await leadRouteFacts(tx.client, ctx.shop, lead.id);
      if (facts.stockLines > 0 && facts.makeLines === 0) throw new DomainError(LEAD_ROUTE_MESSAGES.otherKind('stock'));
      leadLine = { lead, lineId: line.id, lineVersion: line.version, lineNo: input.lineNo };
    }
    // 2, 3. The pool, then the karigar.
    await lockPool(tx, ctx.shop);
    const karigar = await assertKarigarActive(tx, ctx.shop, input.karigarId);

    // 4. List entries must be active (EP-15-S4); the design must exist.
    const refs = await assertActiveReferences(tx, ctx.shop, {
      purityId: input.purityId,
      styleId: input.styleId,
      categoryId: input.categoryId,
    });
    const purity = await tx.client.query<{ label: string }>('select label from purities where id = $1', [refs.purityId]);
    const style = refs.styleId
      ? (await tx.client.query<{ name: string }>('select name from styles where id = $1', [refs.styleId])).rows[0].name
      : null;
    let designId: string | null = null;
    if (input.designId !== undefined) {
      const design = await tx.client.query<{ id: string }>('select id from designs where shop_id = $1 and code = $2', [
        ctx.shop.shopId,
        input.designId,
      ]);
      if (!design.rows[0]) throw new ValidationError('designId', REFERENCE_MESSAGES.unknown('design'));
      designId = design.rows[0].id;
    }

    // 5. Each reference image must be a file the caller may read (EP-09-S6).
    const files = [];
    for (const code of input.referenceImageFileIds ?? []) files.push(await readableFile(tx.client, ctx.shop, ctx.by, code, log));

    // 6. The codes.
    const year = ctx.at.getUTCFullYear();
    const jobCode = await nextCode(tx.client, ctx.shop, { table: 'karigar_jobs', prefix: `MO-${year}`, pad: 3 });
    const orderCopyCode = await nextCode(tx.client, ctx.shop, { table: 'order_copies', prefix: `OC-${year}`, pad: 3 });

    // 7. The job and its order copy point at each other; the job's key to the copy waits for the copy.
    const jobId = randomUUID();
    const orderCopyId = randomUUID();
    const dueAt = new Date(shopDateTime(input.dueDate, 0, 0));
    await tx.client.query('set constraints karigar_jobs_order_copy_id_fkey deferred');
    await tx.client.query(
      `insert into karigar_jobs (id, shop_id, code, order_copy_id, title, style, qty, purity, karigar_id, status, sent_at,
         due_date, target_gross_units, target_net_units, tolerance_units, gold_issued_units)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'sent', $10, $11, $12, $13, $14, $15)`,
      [
        jobId,
        ctx.shop.shopId,
        jobCode,
        orderCopyId,
        title,
        style,
        input.qty,
        purity.rows[0].label,
        karigar.id,
        ctx.at,
        dueAt,
        input.targetGrossG,
        input.targetNetG,
        input.toleranceG,
        input.goldIssuedG,
      ],
    );
    await tx.client.query(
      `insert into order_copies (id, shop_id, code, job_id, brief, qty, purity, purity_id, style_id, category_id, design_id,
         target_gross_units, target_net_units, tolerance_units, gold_issued_units, allowance_bp, karigar_id, due_date,
         created_by, created_by_name, created_at, lead_id, lead_item_id)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23)`,
      [
        orderCopyId,
        ctx.shop.shopId,
        orderCopyCode,
        jobId,
        brief,
        input.qty,
        purity.rows[0].label,
        refs.purityId,
        refs.styleId ?? null,
        refs.categoryId ?? null,
        designId,
        input.targetGrossG,
        input.targetNetG,
        input.toleranceG,
        input.goldIssuedG,
        karigar.wastageBp,
        karigar.id,
        dueAt,
        ctx.by.id,
        ctx.by.name,
        ctx.at,
        leadLine?.lead.id ?? null,
        leadLine?.lineId ?? null,
      ],
    );
    await tx.client.query('set constraints karigar_jobs_order_copy_id_fkey immediate');

    // 8. The gold leaves the pool for the job; zero or too much is refused here. With the pool
    //    switched off zero is still refused but nothing is drawn (postIssue answers null).
    await postIssue(tx, ctx, { jobCode, amountUnits: input.goldIssuedG });

    // 9. The reference images, on the order copy.
    for (const file of files) {
      await attach(tx, ctx.shop, ctx.by, ctx.at, { file, ownerType: 'order_copy', ownerId: orderCopyCode, role: 'reference' });
    }

    // 10. The lead line is routed to the new job and the lead state settled (EP-30-S5, S2).
    let settled: Awaited<ReturnType<typeof settleLeadState>> | null = null;
    if (leadLine) {
      await updateVersioned(tx.client, ctx.shop, {
        table: 'lead_items',
        id: leadLine.lineId,
        expectedVersion: leadLine.lineVersion,
        set: { route_kind: 'make', route_job_id: jobId, routed_at: ctx.at, routed_by: ctx.by.id },
      });
      settled = await settleLeadState(tx, ctx, leadLine.lead);
    }
    // 11, 12. The audit entries and the live event.
    await auditChange(tx, ctx, {
      kind: 'order_copy_job_created',
      entityId: jobCode,
      ref: orderCopyCode,
      summary: `Order copy ${orderCopyCode} sent to ${karigar.name} (${karigar.code}) as job ${jobCode}`,
      before: null,
      after: {
        karigarId: karigar.code,
        title,
        qty: input.qty,
        purityId: input.purityId,
        styleId: input.styleId ?? null,
        categoryId: input.categoryId ?? null,
        targetGrossG: input.targetGrossG,
        targetNetG: input.targetNetG,
        toleranceG: input.toleranceG,
        goldIssuedG: input.goldIssuedG,
        allowanceBp: karigar.wastageBp,
        dueDate: input.dueDate,
        leadId: leadLine?.lead.code ?? null,
        designId: input.designId ?? null,
        referenceImageFileIds: files.map((f) => f.code),
      },
    });
    if (leadLine && settled) {
      await auditLineRoute(tx, ctx, {
        kind: 'line_routed_make',
        leadCode: leadLine.lead.code,
        lineNo: leadLine.lineNo,
        ref: jobCode,
        summary: `Lead ${leadLine.lead.code} line ${leadLine.lineNo + 1} sent to make as job ${jobCode}`,
        before: { state: settled.previous, jobId: null },
        after: { state: settled.state, jobId: jobCode },
      });
    }
    await emitJobChanged(tx, ctx, { code: jobCode, karigarId: karigar.id, version: 1, status: 'sent' });
    return { ok: true, id: jobCode };
  };
}
