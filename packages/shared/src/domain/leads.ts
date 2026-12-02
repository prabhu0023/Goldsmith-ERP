import type { Lead, LeadState } from '../types/jewellery.js';
import { HOUR } from './clock.js';
import { DomainError } from './domain-error.js';
import { type LeadSlaSettings, leadSlaDueAt } from './job-timers.js';
import { shopDate } from './shop-time.js';

export type SlaPhase = 'late' | 'running' | 'met';

export interface SlaState {
  phase: SlaPhase;
  elapsedH: number;
  /** Whole hours left before the limit; 0 once passed. */
  leftH: number;
  label: string;
}

/** A lead's clock runs from arrival until a person works it. */
export const slaRunning = (lead: Pick<Lead, 'state'>): boolean => lead.state === 'needs_glance' || lead.state === 'opened';

export function slaState(lead: Pick<Lead, 'arrivedAt' | 'state'>, now: number, slaHours: number): SlaState {
  const elapsedH = Math.max(0, (now - lead.arrivedAt) / HOUR);
  if (!slaRunning(lead)) {
    return { phase: 'met', elapsedH, leftH: 0, label: lead.state === 'being_worked' ? 'being worked' : 'closed' };
  }
  if (elapsedH >= slaHours) {
    return { phase: 'late', elapsedH, leftH: 0, label: `${slaHours} h limit passed · owner told` };
  }
  const leftH = Math.max(1, Math.ceil(slaHours - elapsedH));
  return { phase: 'running', elapsedH, leftH, label: `within time · ${leftH} h left` };
}

/** A lead converts only when it has lines and every line has been sent one way or the other. */
export const isFullyRouted = (lead: Lead): boolean => lead.items.length > 0 && lead.items.every((i) => i.route !== null);
/** A converted lead is closed as an order; it cannot be marked lost. */
export function assertCanMarkLost(state: LeadState): void {
  if (state === 'converted') throw new DomainError('A converted lead cannot be marked lost.');
}

/** The sentences the lead operations refuse with (EP-28). */
export const LEAD_MESSAGES = {
  nameRequired: 'Add the customer name.',
  itemRequired: 'Add at least one item.',
  itemNameRequired: 'Say what each line is.',
  notGlanced: 'Check and keep this lead first.',
  /** Proposed wording (EP-28-S11 AC3), listed for owner review (FU-EP28-07). */
  reasonRequired: 'Say why the lead was lost.',
  neededByDate: 'That date is not a real date. Check the day, month and year.',
  attachmentNotFree: 'Attach only a photo you uploaded for this lead.',
} as const;
export interface LeadDraft {
  customerName: string;
  items: ReadonlyArray<{ name: string }>;
}
/** A lead typed at the counter needs a name and at least one named line (EP-28-S2, S3). */
export function assertLeadDraft(draft: LeadDraft): void {
  if (draft.customerName.trim() === '') throw new DomainError(LEAD_MESSAGES.nameRequired);
  if (draft.items.length === 0) throw new DomainError(LEAD_MESSAGES.itemRequired);
  if (draft.items.some((item) => item.name.trim() === '')) throw new DomainError(LEAD_MESSAGES.itemNameRequired);
}
/** A lead that still needs a glance is checked and kept before anyone works it (EP-28-S10 AC2). */
export function assertCanStartWorking(state: LeadState): void {
  if (state === 'needs_glance') throw new DomainError(LEAD_MESSAGES.notGlanced);
}
/** "Mrs Nair · 2 × Temple Haram, 1 × Kundan Choker". */
export function leadTitle(customerName: string, items: ReadonlyArray<{ name: string; qty: number }>): string {
  return `${customerName} · ${items.map((item) => `${item.qty} × ${item.name}`).join(', ')}`;
}
export interface LeadSla extends SlaState {
  /** When the lead passes (or passed) its SLA, in UTC ms. */
  dueAt: number;
}
/**
 * The SLA of a lead at `now` from the current settings (EP-28-S8): the due time comes from
 * `leadSlaDueAt` (clock hours until shop hours exist, FU-EP28-02), the clock runs only while
 * nobody works the lead, and hours left are whole hours rounded up, at least 1 while running.
 */
export function leadSla(lead: Pick<Lead, 'arrivedAt' | 'state'>, now: number, settings: LeadSlaSettings): LeadSla {
  const dueAt = leadSlaDueAt(lead.arrivedAt, settings);
  const elapsedH = Math.max(0, (now - lead.arrivedAt) / HOUR);
  if (!slaRunning(lead)) {
    return { phase: 'met', elapsedH, leftH: 0, dueAt, label: lead.state === 'being_worked' ? 'being worked' : 'closed' };
  }
  if (now >= dueAt) {
    return { phase: 'late', elapsedH, leftH: 0, dueAt, label: `${settings.leadSlaHours} h limit passed · owner told` };
  }
  const leftH = Math.max(1, Math.ceil((dueAt - now) / HOUR));
  return { phase: 'running', elapsedH, leftH, dueAt, label: `within time · ${leftH} h left` };
}
/**
 * The internal payload of "Lead arrived / passed its SLA" (EP-28-S13): the lead's state, source and
 * SLA phase, never a phone number or name. `phase: 'arrived'` marks a new lead for EP-11 (lead_new).
 * Screens get only the entity id and version from EP-07 and refetch the lead.
 */
export function leadAlertPayload(lead: {
  state: LeadState;
  source: Lead['source'];
  slaPhase?: SlaPhase;
  arrived?: boolean;
}): { phase?: 'arrived'; state: LeadState; source: Lead['source']; slaPhase: SlaPhase } {
  const slaPhase = lead.slaPhase ?? (slaRunning(lead) ? 'running' : 'met');
  return { ...(lead.arrived ? { phase: 'arrived' as const } : {}), state: lead.state, source: lead.source, slaPhase };
}
/** The inbox tabs (EP-28-S7). */
export const LEAD_TABS = ['glance', 'worked', 'all'] as const;
export type LeadTab = (typeof LEAD_TABS)[number];
const TAB_STATES: Record<LeadTab, readonly LeadState[]> = {
  glance: ['needs_glance'],
  worked: ['opened', 'being_worked'],
  all: ['needs_glance', 'opened', 'being_worked', 'converted', 'lost'],
};
/** The lead states a tab holds. */
export const statesOfTab = (tab: LeadTab): readonly LeadState[] => TAB_STATES[tab];
/** The year in a lead code (LD-2027-001): the shop's Asia/Kolkata year at `at`. */
export const leadCodeYear = (at: number): number => Number(shopDate(at).slice(0, 4));
