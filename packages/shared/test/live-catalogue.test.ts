import { describe, expect, it } from 'vitest';
import {
  ENTITY_READ_PERMISSIONS,
  entityChannel,
  isLiveTopic,
  LIVE_CATALOGUE,
  type LiveCatalogue,
  type LiveCatalogueEntry,
  type LiveServerMessage,
  liveAudienceFor,
  liveEnvelopeSchema,
  liveMessageSeq,
  liveServerMessageSchema,
  OPERATION_RULES,
  parseChannel,
  roleChannel,
  roleMay,
  userChannel,
} from '../src/index.js';

const STAFF = roleChannel('staff');
const OWNER = roleChannel('owner');

/** A valid envelope: "Edit applied" for TAG-8841 at version 7 (EP-07-S2 AC1). */
const envelope = {
  seq: 1043,
  name: 'Edit applied',
  entityType: 'piece',
  entityId: 'TAG-8841',
  entityVersion: 7,
  emittedAt: '2026-11-21T10:00:00.000Z',
  audience: { channels: [userChannel('u-deepak'), STAFF] },
};

describe('live-event catalogue (EP-07-S11)', () => {
  it('S11 AC1: exactly the 10 names and audiences of PRODUCTION-SCOPE §1 plus user.list_changed (EP-08), settings.changed (EP-13, G26), the four EP-22 G26 events, parcel.problem_cleared (EP-24) and the two EP-27 scrap events, approval.moved and set.changed', () => {
    const audiences = Object.values(LIVE_CATALOGUE).map((e) => [
      e.name,
      e.audience({
        actorUserId: 'u-actor',
        proposerUserId: 'u-proposer',
        karigarUserId: 'u-karigar',
        parcelId: 'BATCH-2026-044',
        userId: 'u-target',
        recipientUserId: 'u-recipient',
      } as never),
    ]);
    expect(audiences).toEqual([
      ['Piece billed by one staff member', { channels: [STAFF, OWNER], exceptUserId: 'u-actor' }],
      ['Parcel stopped (mismatch or raised problem)', { channels: [OWNER, 'parcel:BATCH-2026-044'] }],
      ['Edit proposed / token sent', { channels: [OWNER, userChannel('u-proposer')] }],
      ['Edit applied', { channels: [userChannel('u-proposer'), STAFF] }],
      ['Lead arrived / passed its SLA', { channels: [STAFF, OWNER] }],
      ['Karigar job status changed', { channels: [STAFF, OWNER, userChannel('u-karigar')] }],
      ['Parcel handed over by karigar', { channels: [STAFF] }],
      ['Tag saved on a shared parcel', { channels: ['parcel:BATCH-2026-044'], exceptUserId: 'u-actor' }],
      ['Metal pool changed', { channels: [STAFF, OWNER] }],
      ['User deactivated or role changed', { channels: [userChannel('u-target')] }],
      ['User list changed', { channels: [OWNER] }],
      ['Notification changed', { channels: [userChannel('u-recipient')] }],
      ['Setting changed', { channels: [STAFF, OWNER] }],
      ['Parcel released into stock', { channels: [STAFF, OWNER] }],
      ['Piece scrapped', { channels: [STAFF, OWNER] }],
      ['Problem raised on a job or piece', { channels: [STAFF, OWNER] }],
      ['Problem cleared', { channels: [STAFF, OWNER] }],
      ['Problem cleared on a parcel', { channels: [STAFF, OWNER] }],
      ['Scrap requested', { channels: [STAFF, OWNER] }],
      ['Scrap request declined', { channels: [STAFF, OWNER] }],
      ['Jewellery moved on or off approval', { channels: [STAFF, OWNER] }],
      ['Piece set changed', { channels: [STAFF, OWNER] }],
    ]);
    // Each entry is keyed by its own topic.
    for (const [topic, e] of Object.entries(LIVE_CATALOGUE)) expect(e.topic).toBe(topic);
    // No role channel ever reaches a karigar; only their own job and account events do.
    const karigarRole = roleChannel('karigar');
    for (const [, audience] of audiences) expect((audience as { channels: string[] }).channels).not.toContain(karigarRole);
    // Without a linked karigar user or a proposer, the role channels remain.
    expect(liveAudienceFor('karigar_job.status_changed', { karigarUserId: null })).toEqual({ channels: [STAFF, OWNER] });
    expect(liveAudienceFor('edit.applied', { proposerUserId: null })).toEqual({ channels: [STAFF] });
    expect(liveAudienceFor('edit.proposed', { proposerUserId: null })).toEqual({ channels: [OWNER] });
  });

  it('S11 AC1: entity read permissions come from the one permission list', () => {
    for (const ops of Object.values(ENTITY_READ_PERMISSIONS)) {
      for (const op of ops) expect(Object.hasOwn(OPERATION_RULES, op)).toBe(true);
    }
    // A karigar may read only karigar job events (their own: readMyJob), never pieces, parcels,
    // edits, leads or the metal pool.
    const karigarReads = Object.entries(ENTITY_READ_PERMISSIONS)
      .filter(([, ops]) => (ops as readonly string[]).some((op) => roleMay('karigar', op)))
      .map(([entity]) => entity);
    // A karigar's own notices (EP-11) reach only their user channel.
    expect(karigarReads).toEqual(['karigar_job', 'notification']);
    // Events about other users (user.list_changed) need listUsers, so only the owner reads them;
    // a user's own account events pass in the receiver filter regardless.
    expect(ENTITY_READ_PERMISSIONS.user).toEqual(['listUsers']);
    expect(ENTITY_READ_PERMISSIONS.piece).toEqual(['readPiece']);
    // EP-28-S13 AC5: staff and owner read a lead, so they receive 'Lead arrived / passed its SLA'; a karigar does not.
    expect(ENTITY_READ_PERMISSIONS.lead).toEqual(['readLead']);
    // Staff and owner read the pool balance, so they receive 'Metal pool changed'; a karigar does not (EP-18-S12).
    expect(ENTITY_READ_PERMISSIONS.metal_pool).toEqual(['readPoolBalance']);
    // EP-13-S14 AC4: staff and owner read the shop rules, so they receive 'Setting changed'; a karigar does not.
    expect(ENTITY_READ_PERMISSIONS.setting).toEqual(['readSettings']);
    expect(LIVE_CATALOGUE['settings.changed']).toMatchObject({ name: 'Setting changed', entityType: 'setting', refreshesBadges: true });
  });

  it('S2 rule: the envelope schema refuses an extra field', () => {
    expect(liveEnvelopeSchema.safeParse(envelope).success).toBe(true);
    expect(liveEnvelopeSchema.safeParse({ ...envelope, grossG: '48.6100' }).success).toBe(false);
    expect(liveEnvelopeSchema.safeParse({ ...envelope, audience: { ...envelope.audience, phone: 'x' } }).success).toBe(false);
    // emitted at is UTC, and the sequence and version are positive integers.
    expect(liveEnvelopeSchema.safeParse({ ...envelope, emittedAt: '2026-11-21T15:30:00+05:30' }).success).toBe(false);
    expect(liveEnvelopeSchema.safeParse({ ...envelope, seq: 0 }).success).toBe(false);
    expect(liveEnvelopeSchema.safeParse({ ...envelope, entityVersion: 1.5 }).success).toBe(false);
  });

  it('S2 AC3: no envelope field can carry weight, money, name or phone', () => {
    expect(Object.keys(liveEnvelopeSchema.shape).sort()).toEqual(
      ['audience', 'emittedAt', 'entityId', 'entityType', 'entityVersion', 'name', 'seq'].sort(),
    );
    expect(Object.keys(liveEnvelopeSchema.shape.audience.shape).sort()).toEqual(['channels', 'exceptUserId']);
    const keys = [...Object.keys(liveEnvelopeSchema.shape), ...Object.keys(liveEnvelopeSchema.shape.audience.shape)];
    for (const k of keys) expect(k).not.toMatch(/weight|gross|net|units|price|amount|money|rate|customer|phone/i);
  });

  it('S11 AC5: a G26 event is one more entry', () => {
    const reopened: LiveCatalogueEntry<{ parcelId: string }> = {
      topic: 'parcel.reopened',
      name: 'Parcel reopened',
      entityType: 'parcel',
      audience: () => ({ channels: [STAFF, OWNER] }),
      refreshesBadges: true,
    };
    const extended: LiveCatalogue = { ...LIVE_CATALOGUE, 'parcel.reopened': reopened };
    expect(isLiveTopic('parcel.reopened')).toBe(false);
    expect(isLiveTopic('parcel.reopened', extended)).toBe(true);
    expect(liveAudienceFor('parcel.reopened', { parcelId: 'BATCH-2026-044' }, extended)).toEqual({ channels: [STAFF, OWNER] });
    expect(() => liveAudienceFor('parcel.reopened', {})).toThrow(/parcel\.reopened/);
  });
  it('EP-22 G26 (Q2): the four accepted events are catalogue entries for staff and the owner, never a karigar, and refresh badges', () => {
    const topics = ['parcel.released', 'piece.scrapped', 'problem.raised', 'problem.cleared'] as const;
    for (const topic of topics) {
      expect(isLiveTopic(topic)).toBe(true);
      expect(liveAudienceFor(topic, {})).toEqual({ channels: [STAFF, OWNER] });
      expect(LIVE_CATALOGUE[topic].refreshesBadges).toBe(true);
    }
    expect(LIVE_CATALOGUE['parcel.released'].entityType).toBe('parcel');
    expect(topics.slice(1).map((t) => LIVE_CATALOGUE[t].entityType)).toEqual(['piece', 'piece', 'piece']);
    // EP-24-S12: the parcel half of "Problem cleared", to staff and the owner, refreshing badges.
    expect(LIVE_CATALOGUE['parcel.problem_cleared']).toMatchObject({ name: 'Problem cleared on a parcel', entityType: 'parcel', refreshesBadges: true });
    expect(liveAudienceFor('parcel.problem_cleared', {})).toEqual({ channels: [STAFF, OWNER] });
    // EP-27-S10: a scrap request and its decline are piece events for staff and the owner, never a karigar, and refresh badges.
    for (const topic of ['scrap.requested', 'scrap.declined'] as const) {
      expect(LIVE_CATALOGUE[topic]).toMatchObject({ entityType: 'piece', refreshesBadges: true });
      expect(liveAudienceFor(topic, {})).toEqual({ channels: [STAFF, OWNER] });
    }
    expect([LIVE_CATALOGUE['scrap.requested'].name, LIVE_CATALOGUE['scrap.declined'].name]).toEqual(['Scrap requested', 'Scrap request declined']);
    // On approval: a piece moved on or off approval is a piece event for staff and the owner, and refreshes badges.
    expect(LIVE_CATALOGUE['approval.moved']).toMatchObject({ name: 'Jewellery moved on or off approval', entityType: 'piece', refreshesBadges: true });
    expect(liveAudienceFor('approval.moved', {})).toEqual({ channels: [STAFF, OWNER] });
    // EP-22-S7, S10 AC2: a billing reaches staff and the owner, except the seller.
    expect(liveAudienceFor('piece.billed', { actorUserId: 'u-deepak' })).toEqual({ channels: [STAFF, OWNER], exceptUserId: 'u-deepak' });
  });
});

describe('live protocol channels and messages', () => {
  it('names and parses user, role and entity channels', () => {
    expect(parseChannel(userChannel('u-1'))).toEqual({ kind: 'user', userId: 'u-1' });
    expect(parseChannel(roleChannel('owner'))).toEqual({ kind: 'role', role: 'owner' });
    expect(parseChannel(entityChannel('parcel', 'BATCH-2026-044'))).toEqual({
      kind: 'entity',
      entity: 'parcel',
      code: 'BATCH-2026-044',
    });
    expect(parseChannel(entityChannel('karigar_job', 'JOB-0001'))).toEqual({
      kind: 'entity',
      entity: 'karigar_job',
      code: 'JOB-0001',
    });
    for (const bad of ['role:admin', 'piece:TAG-8841', 'user:', ':x', 'nochannel']) expect(parseChannel(bad)).toBeNull();
  });

  it('accepts the server messages, refuses extra fields, and gives the SSE id of each', () => {
    const hello: LiveServerMessage = { type: 'hello', connectionId: 'c-1', userId: 'u-1', role: 'staff', channels: [STAFF], seq: 7 };
    expect(liveServerMessageSchema.safeParse(hello).success).toBe(true);
    expect(liveServerMessageSchema.safeParse({ ...hello, token: 'x' }).success).toBe(false);
    expect(liveServerMessageSchema.safeParse({ type: 'closed', reason: 'access_changed' }).success).toBe(true);
    expect(liveServerMessageSchema.safeParse({ type: 'closed', reason: 'bored' }).success).toBe(false);
    expect(liveServerMessageSchema.safeParse({ type: 'subscribe', channel: 'role:staff' }).success).toBe(false);
    expect(liveMessageSeq(hello)).toBe(7);
    expect(liveMessageSeq({ type: 'refetch_all', seq: 9 })).toBe(9);
    expect(liveMessageSeq({ type: 'presence', parcelId: 'BATCH-2026-044', others: [] })).toBeNull();
    expect(liveMessageSeq({ type: 'closed', reason: 'going_away' })).toBeNull();
  });
});
