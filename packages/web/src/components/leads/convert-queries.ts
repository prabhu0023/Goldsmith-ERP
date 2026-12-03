import { defineAction } from '../../query/action-controller';
import { defineQuery } from '../../query/query-client';
export { leadRoutingQuery } from './lead-routing-queries';
/** The in-stock pieces that look like one line of a lead, first page (EP-30-S3). Read page by page on the screen. */
export const leadLineMatchesQuery = (leadId: string, lineNo: number) => defineQuery({ op: 'listLeadLineMatches', input: { leadId, lineNo } });
/** A link or an unlink changes the line's route, the matches, the lead's state and so the inbox, the drawer and the badges. */
const routeReads = () => [{ op: 'readLeadRouting' }, { op: 'listLeadLineMatches' }, { op: 'listLeads' }, { op: 'readLead' }, { op: 'readRailBadges' }];
export const linkLeadLineToStock = defineAction({ op: 'linkLeadLineToStock', affects: routeReads });
export const unlinkLeadLine = defineAction({ op: 'unlinkLeadLine', affects: routeReads });
