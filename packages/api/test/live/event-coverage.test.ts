/**
 * Live-event coverage guard (EP-40-S9 AC1). Every event in LIVE_CATALOGUE is listed below with the
 * existing test file that triggers it through its real operation (`trigger`) and the test file that
 * checks who receives it (`audience`). A cell is a path under test/, or `{ na }` with the reason.
 *
 * The test fails when a catalogue event has no row, when a row names an event that is no longer in
 * the catalogue, and when a cited file does not exist or does not name the event, either by its
 * topic (`piece.billed`) or by the name the envelope carries (`Piece billed by one staff member`,
 * also reached through `LIVE_CATALOGUE['piece.billed'].name`).
 *
 * To add an event: write its delivery test, then add one row. The row type is checked by typecheck.
 * Events still proposed in gap G26 get a row the day they join the catalogue (FU-025).
 */
import { existsSync, readFileSync } from 'node:fs';
import { LIVE_CATALOGUE } from '@goldsmith/shared';
import { describe, expect, it } from 'vitest';
const ROOT = new URL('../', import.meta.url);
type Cell = string | { na: string };
interface Row {
  /** The test that runs the operation which emits the event. */
  trigger: Cell;
  /** The test that checks the event reaches its audience and nobody else. */
  audience: Cell;
}
const row = (trigger: Cell, audience: Cell = trigger): Row => ({ trigger, audience });
const MANIFEST: Record<keyof typeof LIVE_CATALOGUE, Row> = {
  'piece.billed': row('stock/stock-out-live.test.ts', 'stock/double-sell.test.ts'),
  'parcel.stopped': row('match-gate/stop.test.ts'),
  'edit.proposed': row('edits/live-edits.test.ts'),
  'edit.applied': row('edits/live-edits.test.ts'),
  'lead.alert': row('leads/lead-live.test.ts'),
  'karigar_job.status_changed': row('karigar-jobs/job-live.test.ts', 'live/karigar-events.test.ts'),
  'parcel.handed_over': row('karigar-portal/karigar-live.test.ts'),
  'tag.saved': row('parcels/live-tagging.test.ts'),
  'metal_pool.changed': row('pool/pool-live.test.ts'),
  'user.access_changed': row('live/user-list-changed.test.ts', 'live/karigar-events.test.ts'),
  'user.list_changed': row('live/user-list-changed.test.ts'),
  'notification.changed': row('notifications/notification-list.test.ts', 'notifications/event-rules.test.ts'),
  'settings.changed': row('live/settings-changed.test.ts'),
  'parcel.released': row('match-gate/release.test.ts', 'stock/live-stock.test.ts'),
  'piece.scrapped': row('scrap/scrap-live.test.ts'),
  'scrap.requested': row('scrap/scrap-live.test.ts'),
  'scrap.declined': row('scrap/scrap-live.test.ts'),
  'approval.moved': row('approvals/return-approval-piece.test.ts', 'live/catalogue-delivery.test.ts'),
  'problem.raised': row('problems/clear-live.test.ts'),
  'problem.cleared': row('problems/clear-live.test.ts'),
  'parcel.problem_cleared': row('problems/clear-live.test.ts'),
  'set.changed': row('sets/set-live.test.ts'),
};
const TEST_FILE = /^[a-z0-9-]+\/[a-z0-9-]+\.test\.ts$/;
const catalogueTopics = (): string[] => Object.keys(LIVE_CATALOGUE);
const manifestTopics = (): string[] => Object.keys(MANIFEST);
const cells = (): Array<{ topic: string; column: keyof Row; cell: Cell }> =>
  Object.entries(MANIFEST).flatMap(([topic, r]) => (['trigger', 'audience'] as const).map((column) => ({ topic, column, cell: r[column] })));
const entryOf = (topic: string): { name: string } | undefined => (LIVE_CATALOGUE as Record<string, { name: string }>)[topic];
describe('EP-40-S9 AC1 every live event has a test that triggers it and a test of its audience', () => {
  it('lists every event of the catalogue, and nothing else', () => {
    const missing = catalogueTopics().filter((t) => !manifestTopics().includes(t));
    const gone = manifestTopics().filter((t) => !catalogueTopics().includes(t));
    expect(missing, `catalogue events with no row in test/live/event-coverage.test.ts: ${missing.join(', ')}`).toEqual([]);
    expect(gone, `rows naming an event that is not in LIVE_CATALOGUE: ${gone.join(', ')}`).toEqual([]);
  });
  it('cites, for each event, a file that exists and names the event by its topic or its envelope name', () => {
    const problems: string[] = [];
    for (const { topic, column, cell } of cells()) {
      if (typeof cell !== 'string') continue;
      if (!TEST_FILE.test(cell)) {
        problems.push(`${topic} ${column}: "${cell}" is not a folder/file.test.ts path`);
        continue;
      }
      const url = new URL(cell, ROOT);
      if (!existsSync(url)) {
        problems.push(`${topic} ${column}: ${cell} does not exist`);
        continue;
      }
      const source = readFileSync(url, 'utf8');
      const names = [topic, entryOf(topic)?.name ?? topic];
      if (!names.some((n) => source.includes(n))) problems.push(`${topic} ${column}: ${cell} names neither "${names[0]}" nor "${names[1]}"`);
    }
    expect(problems).toEqual([]);
  });
  it('gives every cell with nothing to test a reason', () => {
    for (const { topic, column, cell } of cells()) {
      if (typeof cell === 'string') continue;
      expect(cell.na.trim().length, `${topic} ${column}: say why there is nothing to test`).toBeGreaterThan(9);
    }
  });
});
