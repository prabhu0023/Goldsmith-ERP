/**
 * Teams (touch estimates). A team is a setting on a staff member, not a role: the person stays staff
 * and keeps what staff do. A person can be in several teams; only staff can be in one, and the owner
 * counts as being in every team. `order_tagging` gates nothing today.
 */
export const TEAM_IDS = ['order_tagging', 'sales', 'finance'] as const;
export type TeamId = (typeof TEAM_IDS)[number];
export const TEAM_LABELS: Record<TeamId, string> = {
  order_tagging: 'Order and tagging',
  sales: 'Sales',
  finance: 'Finance',
};
/** The sentences a team gate answers with. */
export const TEAM_MESSAGES = {
  stockOutFinance: 'Only the finance team or the owner can take pieces out of stock.',
  estimateSales: 'Only the sales team or the owner can make an estimate.',
  customerTermsFinance: "Only the finance team or the owner can change a customer's touch figures and stone rates.",
  staffOnly: 'Only a staff member can be in a team.',
} as const;
