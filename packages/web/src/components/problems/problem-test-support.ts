/** Problem fixtures for the banner, card and screen tests (EP-24). Tests only. */
import { ok } from '../../query/test-support';
import type { ProblemView } from './problem-queries';
/** PR-102 raised by Rajesh on BATCH-2026-044 at 08:40 shop time (03:10 UTC). */
export const problem = (over: Partial<ProblemView> = {}): ProblemView => ({
  id: 'PR-102',
  targetKind: 'parcel',
  targetId: 'BATCH-2026-044',
  text: 'Two kemp stones are loose.',
  raisedByName: 'Rajesh Verma',
  raisedByRole: 'staff',
  raisedAt: '2026-10-01T03:10:00.000Z',
  title: 'Rajesh Verma stopped BATCH-2026-044',
  ...over,
});
/** The `readProblemsOn` answer with these problems. */
export const problemsOn = (...problems: ProblemView[]) => ok({ ok: true, problems });
