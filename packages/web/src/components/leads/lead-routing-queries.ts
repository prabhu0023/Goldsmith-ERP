import { defineQuery } from '../../query/query-client';
/** The lead as the routing screens read it: its lines, each line's route, and the lead state (EP-30-S3, S6, S8). */
export const leadRoutingQuery = (leadId: string) => defineQuery({ op: 'readLeadRouting', input: { leadId }, enabled: leadId !== '' });
