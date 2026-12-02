/**
 * Create Order copy and job (EP-19-S2, S3, S4): owner or staff send work to a karigar. In one
 * transaction the inputs are checked, the pool lock is taken, then the karigar row (lock order:
 * pool, then karigar, EP-18-S5), the order copy and its job in `sent` are written, the gold is
 * issued from the pool (EP-18-S3), the reference images are attached and the audit entry and the
 * live event are recorded. A refusal anywhere rolls all of it back. The allowance is copied from
 * the karigar at send (decision 1a). No weight is pre-filled from a design (BR-19-8, D9).
 */
import { randomUUID } from 'node:crypto';
import { type contract, JOB_MESSAGES, REFERENCE_MESSAGES, shopDate, shopDateTime } from '@goldsmith/shared';
import { auditChange } from '../audit/audit-writer.js';
import { nextCode } from '../db/codes.js';
import { attach } from '../files/attachments.js';
import { readableFile } from '../files/file-access.js';
import type { FileLog } from '../files/store-file.js';
import { assertKarigarActive } from '../karigars/active-check.js';
import { ValidationError } from '../pipeline/api-errors.js';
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
         created_by, created_by_name, created_at)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21)`,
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
      ],
    );
    await tx.client.query('set constraints karigar_jobs_order_copy_id_fkey immediate');

    // 8. The gold leaves the pool for the job; zero or too much is refused here.
    await postIssue(tx, ctx, { jobCode, amountUnits: input.goldIssuedG });

    // 9. The reference images, on the order copy.
    for (const file of files) {
      await attach(tx, ctx.shop, ctx.by, ctx.at, { file, ownerType: 'order_copy', ownerId: orderCopyCode, role: 'reference' });
    }

    // 10, 11. The audit entry and the live event.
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
        leadId: null,
        designId: input.designId ?? null,
        referenceImageFileIds: files.map((f) => f.code),
      },
    });
    await emitJobChanged(tx, ctx, { code: jobCode, karigarId: karigar.id, version: 1, status: 'sent' });
    return { ok: true, id: jobCode };
  };
}
