/**
 * The reorder draft (EP-19-S13, G3): "Order another from Vijay" on a sold-out design returns the
 * design, its category and style, and the maker of its latest piece, with no weight; it stores
 * nothing. A design that is not sold out is refused; a deactivated maker is left out with a note.
 */
import { afterAll, beforeAll, expect, it } from 'vitest';
import { addPiece, describeDb } from '../db/db-test-helpers.js';
import { poolBalance } from '../pool/pool-api-helpers.js';
import { addEntry } from '../reference/reference-test-helpers.js';
import { type Harness, startHarness } from '../support/api-harness.js';
import { addOtherKarigar, type JobShop, newJobShop, sendCounts, sendJob } from './job-api-helpers.js';

describeDb('EP-19-S13 an order copy from a sold-out design', () => {
  let h: Harness;
  let s: JobShop;
  let vijayId: string;

  /** A design with pieces in these states, each made by `makerId`, latest last. */
  const addDesign = async (code: string, name: string, pieces: Array<{ tag: string; status: string; makerId: string; soldAt?: string }>) => {
    const category = await h.pool.query<{ id: string }>(`select id from categories where shop_id = $1 and code = 'CAT-002'`, [s.shop.shopId]);
    const style = await h.pool.query<{ id: string }>(`select id from styles where shop_id = $1 and code = 'STY-002'`, [s.shop.shopId]);
    const design = await h.pool.query<{ id: string }>(
      'insert into designs (shop_id, code, name, category_id, style_id) values ($1, $2, $3, $4, $5) returning id',
      [s.shop.shopId, code, name, category.rows[0].id, style.rows[0].id],
    );
    for (const piece of pieces) {
      const id = await addPiece(h.pool, s.shop, piece.tag);
      await h.pool.query(
        `update pieces set design_id = $2, made_by_id = $3, status = $4, in_stock_at = '2026-08-01T05:00:00Z', sold_at = $5 where id = $1`,
        [id, design.rows[0].id, piece.makerId, piece.status, piece.soldAt ?? null],
      );
    }
  };

  beforeAll(async () => {
    h = await startHarness({ production: true });
    s = await newJobShop(h);
    vijayId = (await addOtherKarigar(h, s)).karigarId;
    await addEntry(h.pool, s.shop, 'categories', { code: 'CAT-002', name: 'Pendant' });
    await addEntry(h.pool, s.shop, 'styles', { code: 'STY-002', name: 'Antique' });
    // Peacock Ruby Pendant: an older piece by Lakshmi, the last one (TAG-7914) by Vijay; none in stock.
    await addDesign('DS-001', 'Peacock Ruby Pendant', [
      { tag: 'TAG-7901', status: 'billed', makerId: s.karigarId, soldAt: '2026-09-02T06:00:00Z' },
      { tag: 'TAG-7914', status: 'billed', makerId: vijayId, soldAt: '2026-10-15T06:00:00Z' },
    ]);
    await addDesign('DS-002', 'Kasu Mala', [{ tag: 'TAG-7920', status: 'in_stock', makerId: s.karigarId }]);
  });

  afterAll(async () => {
    await h?.close();
  });

  const draft = (designId: string, session = s.staff) => h.call('readReorderDraft', { designId }, { session });

  it('AC1: the draft has the design, its category, style Antique and Vijay Kumar · KG-VK', async () => {
    expect(await draft('DS-001')).toEqual({
      status: 200,
      body: {
        ok: true,
        draft: {
          designId: 'DS-001',
          title: 'Peacock Ruby Pendant',
          category: { id: 'CAT-002', name: 'Pendant' },
          style: { id: 'STY-002', name: 'Antique' },
          karigar: { id: 'KG-VK', name: 'Vijay Kumar' },
          karigarNote: null,
        },
      },
    });
  });

  it('AC2: no weight from the pieces or the design is in the draft', async () => {
    const body = (await draft('DS-001')).body;
    expect(Object.keys(body.draft as object).sort()).toEqual(['category', 'designId', 'karigar', 'karigarNote', 'style', 'title']);
    expect(JSON.stringify(body)).not.toMatch(/G"|units|weight|48\.6500|41\.5900/);
  });

  it('AC3: sending the draft stores the design on the order copy and no lead', async () => {
    const jobId = await sendJob(h, s, { designId: 'DS-001', karigarId: 'KG-VK', title: 'Peacock Ruby Pendant' });
    const copy = await h.pool.query<{ design_code: string; lead_id: string | null }>(
      `select d.code as design_code, oc.lead_id from order_copies oc
         join karigar_jobs j on j.id = oc.job_id join designs d on d.id = oc.design_id
        where j.shop_id = $1 and j.code = $2`,
      [s.shop.shopId, jobId],
    );
    expect(copy.rows).toEqual([{ design_code: 'DS-001', lead_id: null }]);
    expect((await h.call('readJob', { jobId }, { session: s.staff })).body.job).toMatchObject({ designId: 'DS-001' });
  });

  it('AC4: a maker deactivated since is left out, with a note to pick another', async () => {
    await h.pool.query(`update karigars set status = 'deactivated' where id = $1`, [vijayId]);
    try {
      expect((await draft('DS-001')).body.draft).toMatchObject({
        karigar: null,
        karigarNote: 'Vijay Kumar is no longer active. Pick another karigar.',
      });
    } finally {
      await h.pool.query(`update karigars set status = 'active' where id = $1`, [vijayId]);
    }
  });

  it('AC5: the draft creates nothing and issues no gold', async () => {
    const counts = await sendCounts(h, s);
    const balance = await poolBalance(h.pool, s.shop);
    expect((await draft('DS-001')).status).toBe(200);
    expect(await sendCounts(h, s)).toEqual(counts);
    expect(await poolBalance(h.pool, s.shop)).toBe(balance);
  });

  it('rule: a design that is not sold out, or unknown, is a validation on designId', async () => {
    expect(await draft('DS-002')).toEqual({
      status: 400,
      body: { code: 'validation', field: 'designId', message: 'Kasu Mala still has pieces in stock.' },
    });
    expect(await draft('DS-404')).toEqual({
      status: 400,
      body: { code: 'validation', field: 'designId', message: 'Pick a design from the list.' },
    });
  });

  it('rule: a karigar is refused', async () => {
    expect(await draft('DS-001', s.karigar)).toEqual({
      status: 403,
      body: { code: 'forbidden', message: 'A karigar can only work on their own jobs.' },
    });
  });
});
