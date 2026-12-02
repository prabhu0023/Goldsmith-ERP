/**
 * EP-24-S8 (server) and S1 AC3: List Open problems, oldest first and cursor paged, and Read
 * Problems on a target, both scoped by role: the owner sees every problem, staff those on parcels
 * and pieces, a karigar only those on his own jobs.
 */
import { problemCardTitle, problemRaisedLine } from '@goldsmith/shared';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { describeDb } from '../db/db-test-helpers.js';
import { addOtherKarigar, type JobShop, newJobShop, sendJob } from '../karigar-jobs/job-api-helpers.js';
import { addParcel } from '../live/live-test-helpers.js';
import { addStaff, newParcelShop } from '../parcels/parcel-test-helpers.js';
import { type Harness, SERVER_NOW, startHarness } from '../support/api-harness.js';
import { clear, HALLMARK, LOOSE, raise, stockPiece, UNDER } from './problem-test-helpers.js';
interface View {
  id: string;
  targetKind: string;
  targetId: string;
  text: string;
  raisedByName: string | null;
  raisedByRole: string | null;
  raisedAt: string;
  title: string;
}
const FULL = `${LOOSE}. I need a replacement before I can finish.`;
const hhmm = (iso: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
describeDb('EP-24-S8 the open-problem reads', () => {
  let h: Harness;
  beforeAll(async () => {
    h = await startHarness({ production: true, poolSize: 8 });
  });
  afterAll(async () => {
    await h?.close();
  });
  const list = async (session: string, input: Record<string, unknown> = {}) => {
    const res = await h.call('listOpenProblems', input, { session });
    expect(res.status, JSON.stringify(res.body)).toBe(200);
    return res.body as { items: View[]; nextCursor: string | null };
  };
  const on = (session: string, targetKind: string, targetId: string) => h.call('readProblemsOn', { targetKind, targetId }, { session });
  /** A job shop with Vijay Kumar's job (raised by him), a parcel and TAG-8802 each with a problem from Rajesh. */
  const mixedShop = async (s: JobShop) => {
    const vijay = await addOtherKarigar(h, s);
    const jobId = await sendJob(h, s, { karigarId: 'KG-VK' });
    await addParcel(h.pool, s.shop, 'BATCH-2026-044', s.karigarId);
    await stockPiece(h, s.shop, 'TAG-8802');
    const job = (await raise(h, vijay.session, 'job', jobId, FULL)).body.id as string;
    const parcel = (await raise(h, s.staff, 'parcel', 'BATCH-2026-044', UNDER)).body.id as string;
    const piece = (await raise(h, s.staff, 'piece', 'TAG-8802', HALLMARK)).body.id as string;
    return { vijay, jobId, job, parcel, piece };
  };
  it('S1 AC3: the open read returns the job\'s problem, and nothing for a parcel whose only problem is cleared', async () => {
    const s = await newJobShop(h);
    const { jobId, job, parcel } = await mixedShop(s);
    expect((await clear(h, s.owner, parcel)).status).toBe(200);
    const forJob = await on(s.owner, 'job', jobId);
    expect(forJob.status).toBe(200);
    expect((forJob.body.problems as View[]).map((p) => p.id)).toEqual([job]);
    expect(await on(s.owner, 'parcel', 'BATCH-2026-044')).toEqual({ status: 200, body: { ok: true, problems: [] } });
  });
  it('S8 AC1: the owner\'s card reads "Vijay Kumar stopped his own job …" with the text and the raise time', async () => {
    const s = await newJobShop(h);
    const { jobId, job } = await mixedShop(s);
    // 08:40 in Asia/Kolkata.
    await h.pool.query(`update problems set raised_at = '2026-11-21T03:10:00Z' where shop_id = $1 and code = $2`, [s.shop.shopId, job]);
    const card = (await list(s.owner)).items.find((p) => p.id === job);
    expect(card).toEqual({
      id: job,
      targetKind: 'job',
      targetId: jobId,
      text: FULL,
      raisedByName: 'Vijay Kumar',
      raisedByRole: 'karigar',
      raisedAt: '2026-11-21T03:10:00.000Z',
      title: `Vijay Kumar stopped his own job ${jobId}`,
    });
    expect(card?.title).toBe(problemCardTitle({ raisedByName: 'Vijay Kumar', raisedByRole: 'karigar', targetKind: 'job', targetId: jobId }));
    expect(problemRaisedLine('karigar', hhmm(card?.raisedAt as string))).toBe('Raised from the bench 08:40');
  });
  it('S8 AC2: three open problems raised at 08:40, 09:05 and 10:20 come back in that order and count as three blocking cards', async () => {
    const s = await newParcelShop(h);
    const codes: string[] = [];
    for (const tag of ['TAG-8801', 'TAG-8802', 'TAG-8803']) {
      await stockPiece(h, s.shop, tag);
      codes.push((await raise(h, s.staff, 'piece', tag, HALLMARK)).body.id as string);
    }
    const times = { [codes[0]]: '2026-11-21T04:50:00Z', [codes[1]]: '2026-11-21T03:10:00Z', [codes[2]]: '2026-11-21T03:35:00Z' };
    for (const [code, at] of Object.entries(times)) {
      await h.pool.query('update problems set raised_at = $3 where shop_id = $1 and code = $2', [s.shop.shopId, code, at]);
    }
    const items = (await list(s.owner)).items;
    expect(items.map((p) => [p.targetId, hhmm(p.raisedAt)])).toEqual([
      ['TAG-8802', '08:40'],
      ['TAG-8803', '09:05'],
      ['TAG-8801', '10:20'],
    ]);
    const badges = await h.call('readRailBadges', {}, { session: s.owner });
    expect(badges.status).toBe(200);
    expect((badges.body.badges as { decisions: number }).decisions).toBe(3);
  });
  it('S8 AC3: Rajesh (staff) sees the parcel and piece problems only; Vijay his own job only; Lakshmi nothing', async () => {
    const s = await newJobShop(h);
    const { vijay, job, parcel, piece } = await mixedShop(s);
    expect((await list(s.owner)).items.map((p) => p.id).sort()).toEqual([job, parcel, piece].sort());
    expect((await list(s.staff)).items.map((p) => p.id).sort()).toEqual([parcel, piece].sort());
    expect((await list(vijay.session)).items.map((p) => p.id)).toEqual([job]);
    expect((await list(s.karigar)).items).toEqual([]);
  });
  it('S8 AC4: Deepak reads the problems on TAG-8802: text, raiser, role and raise time', async () => {
    const s = await newParcelShop(h);
    await stockPiece(h, s.shop, 'TAG-8802');
    const code = (await raise(h, s.staff, 'piece', 'TAG-8802', HALLMARK)).body.id as string;
    const deepak = await addStaff(h, s);
    expect(await on(deepak.session, 'piece', 'tag-8802')).toEqual({
      status: 200,
      body: {
        ok: true,
        problems: [
          {
            id: code,
            targetKind: 'piece',
            targetId: 'TAG-8802',
            text: HALLMARK,
            raisedByName: 'Rajesh Verma',
            raisedByRole: 'staff',
            raisedAt: SERVER_NOW.toISOString(),
            title: 'Rajesh Verma stopped TAG-8802',
          },
        ],
      },
    });
  });
  it('S8 AC5: 60 open problems page oldest first by cursor; a forged cursor is a validation refusal', async () => {
    const s = await newParcelShop(h);
    const parcelId = await addParcel(h.pool, s.shop, 'BATCH-2026-050', s.karigarId);
    await h.pool.query(
      `insert into problems (shop_id, code, target_kind, parcel_id, text, raised_by_name, raised_by_role, raised_at, status)
       select $1, 'PR-' || (500 + n), 'parcel', $2, 'Problem ' || n, 'Rajesh Verma', 'staff',
              timestamptz '2026-11-21T03:00:00Z' + n * interval '1 minute', 'open'
         from generate_series(1, 60) n`,
      [s.shop.shopId, parcelId],
    );
    const seen: string[] = [];
    let cursor: string | undefined;
    const sizes: number[] = [];
    for (;;) {
      const page = await list(s.owner, { pageSize: 25, ...(cursor ? { cursor } : {}) });
      sizes.push(page.items.length);
      seen.push(...page.items.map((p) => p.text));
      if (page.nextCursor === null) break;
      cursor = page.nextCursor;
    }
    expect(sizes).toEqual([25, 25, 10]);
    expect(seen).toEqual(Array.from({ length: 60 }, (_, i) => `Problem ${i + 1}`));
    const bad = await h.call('listOpenProblems', { cursor: 'not-a-cursor' }, { session: s.owner });
    expect(bad).toMatchObject({ status: 400, body: { code: 'validation', field: 'cursor' } });
  });
  it('S8 rule: a karigar reading a parcel or piece is forbidden, another karigar\'s job is not_found; staff on a job is forbidden; unknown targets are not_found', async () => {
    const s = await newJobShop(h);
    const { vijay, jobId } = await mixedShop(s);
    const lakshmiJob = await sendJob(h, s);
    for (const [kind, id] of [
      ['parcel', 'BATCH-2026-044'],
      ['piece', 'TAG-8802'],
    ]) {
      expect(await on(vijay.session, kind, id)).toEqual({
        status: 403,
        body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' },
      });
    }
    expect(await on(vijay.session, 'job', lakshmiJob)).toMatchObject({ status: 404, body: { code: 'not_found' } });
    expect((await on(vijay.session, 'job', jobId)).status).toBe(200);
    expect(await on(s.staff, 'job', jobId)).toMatchObject({ status: 403, body: { code: 'forbidden' } });
    expect(await on(s.owner, 'parcel', 'BATCH-2026-999')).toMatchObject({ status: 404, body: { code: 'not_found' } });
    expect(await on(s.owner, 'piece', 'TAG-0000')).toMatchObject({ status: 404, body: { code: 'not_found' } });
    expect(await on(s.owner, 'job', 'MO-2026-999')).toMatchObject({ status: 404, body: { code: 'not_found' } });
    expect(await h.call('readProblemsOn', { targetKind: 'lead', targetId: 'LD-1' }, { session: s.owner })).toMatchObject({
      status: 400,
      body: { code: 'validation', field: 'targetKind' },
    });
  });
});
