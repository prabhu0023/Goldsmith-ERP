/**
 * The live-event catalogue (EP-07-S11, PRODUCTION-SCOPE §1). Each entry is keyed by its outbox
 * topic and fixes the event's name, entity type and audience; an emitting service function only
 * names the topic and the registry routes it. Holds were removed from v1, so there is no "piece
 * held" event. A further event (README gap G26) is one more entry: code that reads the catalogue
 * takes it as a parameter, so the transport needs no change. The four accepted EP-22 G26 events
 * (parcel.released, piece.scrapped, problem.raised, problem.cleared) are emitted only by the piece
 * transition module (packages/api/src/stock/update-piece-state.ts). The two scrap events
 * (scrap.requested, scrap.declined, EP-27-S10) are emitted by the scrap handlers. approval.moved is
 * emitted by the on-approval handlers for each piece they move or hold.
 *
 * After routing, every receiver is still filtered by its permissions (EP-07-S5): the entity
 * type's read permissions below are operation names from the one permission list.
 */
import type { PermissionName } from '../permissions/permissions.js';
import type { LiveAudience, LiveEntityType } from './live-envelope.js';
import { entityChannel, roleChannel, userChannel } from './live-protocol.js';

export interface LiveCatalogueEntry<P = Record<string, unknown>> {
  topic: string;
  /** The exact name in PRODUCTION-SCOPE §1; the envelope's `name`. */
  name: string;
  entityType: LiveEntityType;
  /** The channels (and the excluded user) the event goes to, from the emitter's facts. */
  audience(params: P): LiveAudience;
  /** Whether the event can change a rail badge count (EP-07-S9). */
  refreshesBadges: boolean;
}

/** Any catalogue: the shared one, or the shared one plus a proposed entry. */
export type LiveCatalogue = Readonly<Record<string, LiveCatalogueEntry<never>>>;

/** No audience facts needed: the audience is fixed roles. */
type NoParams = Partial<Record<never, never>>;

const entry = <P>(e: LiveCatalogueEntry<P>): LiveCatalogueEntry<P> => e;

const STAFF = roleChannel('staff');
const OWNER = roleChannel('owner');

/** The one shop-wide metal pool's entity id (D7: one shop, one pool). */
export const METAL_POOL_ENTITY_ID = 'metal-pool';

export const LIVE_CATALOGUE = {
  // EP-22-S7, S10: to staff and the owner, except the seller.
  'piece.billed': entry<{ actorUserId: string }>({
    topic: 'piece.billed',
    name: 'Piece billed by one staff member',
    entityType: 'piece',
    audience: ({ actorUserId }) => ({ channels: [STAFF, OWNER], exceptUserId: actorUserId }),
    refreshesBadges: true,
  }),
  // EP-21-S13: also to whoever has the parcel open (staff tag and check forms freeze).
  'parcel.stopped': entry<{ parcelId: string }>({
    topic: 'parcel.stopped',
    name: 'Parcel stopped (mismatch or raised problem)',
    entityType: 'parcel',
    audience: ({ parcelId }) => ({ channels: [OWNER, entityChannel('parcel', parcelId)] }),
    refreshesBadges: true,
  }),
  // EP-25: also to the proposer's own channel, so their open proposal refreshes on agree, refuse and void.
  'edit.proposed': entry<{ proposerUserId: string | null }>({
    topic: 'edit.proposed',
    name: 'Edit proposed / token sent',
    entityType: 'piece_edit',
    audience: ({ proposerUserId }) => ({
      channels: proposerUserId === null ? [OWNER] : [OWNER, userChannel(proposerUserId)],
    }),
    refreshesBadges: true,
  }),
  'edit.applied': entry<{ proposerUserId: string | null }>({
    topic: 'edit.applied',
    name: 'Edit applied',
    entityType: 'piece',
    audience: ({ proposerUserId }) => ({
      channels: proposerUserId === null ? [STAFF] : [userChannel(proposerUserId), STAFF],
    }),
    refreshesBadges: true,
  }),
  'lead.alert': entry<NoParams>({
    topic: 'lead.alert',
    name: 'Lead arrived / passed its SLA',
    entityType: 'lead',
    audience: () => ({ channels: [STAFF, OWNER] }),
    refreshesBadges: true,
  }),
  'karigar_job.status_changed': entry<{ karigarUserId: string | null }>({
    topic: 'karigar_job.status_changed',
    name: 'Karigar job status changed',
    entityType: 'karigar_job',
    audience: ({ karigarUserId }) => ({
      channels: karigarUserId === null ? [STAFF, OWNER] : [STAFF, OWNER, userChannel(karigarUserId)],
    }),
    refreshesBadges: true,
  }),
  'parcel.handed_over': entry<NoParams>({
    topic: 'parcel.handed_over',
    name: 'Parcel handed over by karigar',
    entityType: 'parcel',
    audience: () => ({ channels: [STAFF] }),
    refreshesBadges: true,
  }),
  'tag.saved': entry<{ actorUserId: string; parcelId: string }>({
    topic: 'tag.saved',
    name: 'Tag saved on a shared parcel',
    entityType: 'piece',
    audience: ({ actorUserId, parcelId }) => ({ channels: [entityChannel('parcel', parcelId)], exceptUserId: actorUserId }),
    refreshesBadges: false,
  }),
  'metal_pool.changed': entry<NoParams>({
    topic: 'metal_pool.changed',
    name: 'Metal pool changed',
    entityType: 'metal_pool',
    audience: () => ({ channels: [STAFF, OWNER] }),
    refreshesBadges: false,
  }),
  'user.access_changed': entry<{ userId: string }>({
    topic: 'user.access_changed',
    name: 'User deactivated or role changed',
    entityType: 'user',
    audience: ({ userId }) => ({ channels: [userChannel(userId)] }),
    refreshesBadges: false,
  }),
  'user.list_changed': entry<NoParams>({
    topic: 'user.list_changed',
    name: 'User list changed',
    entityType: 'user',
    audience: () => ({ channels: [OWNER] }),
    refreshesBadges: false,
  }),
  // EP-11-S10: a notice was added to, or marked read in, the recipient's in-app list.
  'notification.changed': entry<{ recipientUserId: string }>({
    topic: 'notification.changed',
    name: 'Notification changed',
    entityType: 'notification',
    audience: ({ recipientUserId }) => ({ channels: [userChannel(recipientUserId)] }),
    refreshesBadges: false,
  }),
  // G26 accepted (EP-13-S14): the entity id is the setting key, the version the settings row's.
  'settings.changed': entry<NoParams>({
    topic: 'settings.changed',
    name: 'Setting changed',
    entityType: 'setting',
    audience: () => ({ channels: [STAFF, OWNER] }),
    refreshesBadges: true,
  }),
  // G26 accepted (EP-22, Q2): emitted by the piece transition module only. The entity id is the
  // parcel code (parcel version) for a release, else the tag number (piece version).
  'parcel.released': entry<NoParams>({
    topic: 'parcel.released',
    name: 'Parcel released into stock',
    entityType: 'parcel',
    audience: () => ({ channels: [STAFF, OWNER] }),
    refreshesBadges: true,
  }),
  'piece.scrapped': entry<NoParams>({
    topic: 'piece.scrapped',
    name: 'Piece scrapped',
    entityType: 'piece',
    audience: () => ({ channels: [STAFF, OWNER] }),
    refreshesBadges: true,
  }),
  'problem.raised': entry<NoParams>({
    topic: 'problem.raised',
    name: 'Problem raised on a job or piece',
    entityType: 'piece',
    audience: () => ({ channels: [STAFF, OWNER] }),
    refreshesBadges: true,
  }),
  'problem.cleared': entry<NoParams>({
    topic: 'problem.cleared',
    name: 'Problem cleared',
    entityType: 'piece',
    audience: () => ({ channels: [STAFF, OWNER] }),
    refreshesBadges: true,
  }),
  // EP-24-S12: the parcel half of G26 "Problem cleared". Emitted by clearProblem on a parcel; the
  // payload carries the parcel's status after the clear (open, or still stopped).
  'parcel.problem_cleared': entry<NoParams>({
    topic: 'parcel.problem_cleared',
    name: 'Problem cleared on a parcel',
    entityType: 'parcel',
    audience: () => ({ channels: [STAFF, OWNER] }),
    refreshesBadges: true,
  }),
  // G26 accepted (EP-27-S10): emitted by requestScrap and ownerDeclineScrap. The entity id is the
  // tag number and the version the piece's after the move; the payload is `{ requestId }`.
  'scrap.requested': entry<NoParams>({
    topic: 'scrap.requested',
    name: 'Scrap requested',
    entityType: 'piece',
    audience: () => ({ channels: [STAFF, OWNER] }),
    refreshesBadges: true,
  }),
  'scrap.declined': entry<NoParams>({
    topic: 'scrap.declined',
    name: 'Scrap request declined',
    entityType: 'piece',
    audience: () => ({ channels: [STAFF, OWNER] }),
    refreshesBadges: true,
  }),
  // On approval: emitted for each piece a memo sends out, takes back, holds for a weight difference or
  // sells. The entity id is the tag number and the version the piece's after the move.
  'approval.moved': entry<NoParams>({
    topic: 'approval.moved',
    name: 'Jewellery moved on or off approval',
    entityType: 'piece',
    audience: () => ({ channels: [STAFF, OWNER] }),
    refreshesBadges: true,
  }),
  // A piece set was made, changed or sold. The entity id is the set code and the version the set's.
  // Piece changes (a piece added, removed, swapped or sold with its set) are told through it: its
  // payload names the tags, and the web refetches the sets and every open piece read.
  'set.changed': entry<NoParams>({
    topic: 'set.changed',
    name: 'Piece set changed',
    entityType: 'piece_set',
    audience: () => ({ channels: [STAFF, OWNER] }),
    refreshesBadges: false,
  }),
} as const satisfies LiveCatalogue;

export type LiveTopic = keyof typeof LIVE_CATALOGUE;

/** The audience facts an emitter supplies for `topic` (e.g. the billing user for piece.billed). */
export type LiveAudienceParams<T extends LiveTopic> = Parameters<(typeof LIVE_CATALOGUE)[T]['audience']>[0];

/** Whether `topic` is in the catalogue (the shared one unless another is given). */
export function isLiveTopic(topic: string, catalogue: LiveCatalogue = LIVE_CATALOGUE): boolean {
  return Object.hasOwn(catalogue, topic);
}

/** The catalogue entry for `topic`, or undefined. */
export function liveEntryFor(topic: string, catalogue: LiveCatalogue = LIVE_CATALOGUE): LiveCatalogueEntry<never> | undefined {
  return Object.hasOwn(catalogue, topic) ? catalogue[topic] : undefined;
}

/** The audience the catalogue gives `topic` for the emitter's facts; throws for an unknown topic. */
export function liveAudienceFor(topic: string, params: object, catalogue: LiveCatalogue = LIVE_CATALOGUE): LiveAudience {
  const found = liveEntryFor(topic, catalogue);
  if (!found) throw new Error(`Unknown live event "${topic}": it is not in the live-event catalogue`);
  return found.audience(params as never);
}

/**
 * The operations whose permission lets a role read an entity type's events, from the one
 * permission list (`OPERATION_RULES`): a receiver whose role may run none of them gets no event
 * about that entity. A karigar's `readMyJob` covers only their own jobs (karigar scope). A `user`
 * event about the receiver's own account always passes (`user.access_changed`); one about another
 * user needs `listUsers` (`user.list_changed`, owner only).
 */
export const ENTITY_READ_PERMISSIONS = {
  piece: ['readPiece'],
  parcel: ['saveTag'],
  piece_edit: ['proposeEdit'],
  lead: ['readLead'],
  karigar_job: ['createOrderCopyAndJob', 'readMyJob'],
  metal_pool: ['readPoolBalance'],
  user: ['listUsers'],
  notification: ['listMyNotifications'],
  setting: ['readSettings'],
  piece_set: ['readSet'],
} as const satisfies Record<LiveEntityType, readonly PermissionName[]>;
