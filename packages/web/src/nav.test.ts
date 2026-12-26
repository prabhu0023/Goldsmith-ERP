import { roleMay } from '@goldsmith/shared';
import { describe, expect, it } from 'vitest';
import { canOpenRoute, isRouteId, navFor, ownerOnlyRoutes, resolveRoute, routeTitles } from './nav';
import type { RouteId } from './nav';

const ids = (role: 'owner' | 'staff' | 'karigar') => navFor(role).flatMap((s) => s.items.map((i) => i.id));

describe('navFor (EP-05-S11 AC2)', () => {
  it('the staff rail has no Staff entry', () => {
    expect(ids('staff')).not.toContain('staff-directory');
  });
  it("the owner's rail has it", () => {
    expect(ids('owner')).toContain('staff-directory');
  });
  it('EP-06-S12 AC3: the staff rail has no Security log; the owner rail has it', () => {
    expect(ids('staff')).not.toContain('security');
    expect(ids('karigar')).not.toContain('security');
    expect(ids('owner')).toContain('security');
  });
});
describe('Stock-out on the staff rail', () => {
  it('is hidden from staff outside the finance team and shown to finance staff and to a rail built with no teams given', () => {
    const has = (role: 'staff', teams?: Parameters<typeof navFor>[1]) =>
      navFor(role, teams).flatMap((s) => s.items.map((i) => i.id)).includes('stock-out');
    expect(has('staff', [])).toBe(false);
    expect(has('staff', ['sales', 'order_tagging'])).toBe(false);
    expect(has('staff', ['finance'])).toBe(true);
    expect(has('staff')).toBe(true);
  });
});
describe('karigar jobs on the rail (EP-19-S8)', () => {
  it('job-tracker is on both rails after Parcels in, keeps order-copy highlighted and is not owner-only', () => {
    for (const role of ['staff', 'owner'] as const) {
      const items = navFor(role).flatMap((s) => s.items);
      const at = items.findIndex((i) => i.id === 'job-tracker');
      expect(at, role).toBeGreaterThan(-1);
      expect(items[at - 1].id).toBe('parcels');
      expect(items[at]).toMatchObject({ label: 'Karigar jobs', also: ['order-copy'] });
      expect(items.find((i) => i.id === 'leads')?.also).not.toContain('order-copy');
    }
    expect(ownerOnlyRoutes.has('job-tracker')).toBe(false);
    expect(ownerOnlyRoutes.has('order-copy')).toBe(false);
    expect(routeTitles['job-tracker']).toBe('Karigar jobs');
  });
});
describe('On approval on the rail', () => {
  it('is on both rails, after Stock-out for staff and after Showroom stock for the owner, keeps its three screens highlighted and is not owner-only', () => {
    for (const [role, before] of [
      ['staff', 'stock-out'],
      ['owner', 'stock'],
    ] as const) {
      const items = navFor(role).flatMap((s) => s.items);
      const at = items.findIndex((i) => i.id === 'on-approval');
      expect(at, role).toBeGreaterThan(-1);
      expect(items[at - 1].id, role).toBe(before);
      expect(items[at]).toMatchObject({ label: 'On approval', also: ['approval-new', 'approval-memo', 'approval-print'] });
    }
    for (const id of ['on-approval', 'approval-new', 'approval-memo', 'approval-print'] as const) {
      expect(ownerOnlyRoutes.has(id), id).toBe(false);
      expect(canOpenRoute('staff', id), id).toBe(true);
      expect(canOpenRoute('karigar', id), id).toBe(false);
    }
  });
});
describe('route guard (EP-08 D-E, S13)', () => {
  const allIds = Object.keys(routeTitles) as RouteId[];
  it('owner-only routes are the owner rail minus the staff rail', () => {
    expect([...ownerOnlyRoutes].sort()).toEqual(
      ['decisions', 'karigar-new', 'karigars', 'metal-pool', 'piece-categories', 'scales', 'security', 'shop-settings', 'staff-directory', 'staff-new'].sort(),
    );
  });
  it('the owner-only set agrees with the permission list', () => {
    const closedToStaff = (op: string) => !roleMay('staff', op) && roleMay('owner', op);
    for (const op of ['listUsers', 'createUser', 'listAuditEntries', 'upsertScale', 'onboardKarigar', 'listPoolEntries', 'setSetting', 'createSubType']) expect(closedToStaff(op)).toBe(true);
    for (const id of ['staff-directory', 'staff-new', 'security', 'scales', 'karigar-new', 'metal-pool', 'shop-settings', 'piece-categories']) expect(ownerOnlyRoutes.has(id as RouteId)).toBe(true);
  });
  it('staff may open every route except the owner-only ones and k-jobs', () => {
    for (const id of allIds) expect(canOpenRoute('staff', id)).toBe(!ownerOnlyRoutes.has(id) && id !== 'k-jobs');
  });
  it('the owner may open everything except k-jobs', () => {
    for (const id of allIds) expect(canOpenRoute('owner', id)).toBe(id !== 'k-jobs');
  });
  it('the karigar may open only k-jobs', () => {
    for (const id of allIds) expect(canOpenRoute('karigar', id)).toBe(id === 'k-jobs');
  });
  it('a closed route resolves to the role landing route', () => {
    expect(resolveRoute('staff', 'security')).toEqual({ id: 'today', redirected: true });
    expect(resolveRoute('karigar', 'stock')).toEqual({ id: 'k-jobs', redirected: true });
    expect(resolveRoute('owner', 'security')).toEqual({ id: 'security', redirected: false });
  });
  it('isRouteId knows the route ids and nothing else', () => {
    expect(isRouteId('security')).toBe(true);
    expect(isRouteId('toString')).toBe(false);
    expect(isRouteId('')).toBe(false);
  });
});
describe('Estimates on the rail', () => {
  it('is on both rails after On approval, keeps its three screens highlighted, and is not owner-only', () => {
    for (const role of ['staff', 'owner'] as const) {
      const items = navFor(role).flatMap((s) => s.items);
      const at = items.findIndex((i) => i.id === 'estimates');
      expect(at, role).toBeGreaterThan(-1);
      expect(items[at - 1].id, role).toBe('on-approval');
      expect(items[at]).toMatchObject({ label: 'Estimates', also: ['estimate-new', 'estimate-view', 'estimate-print'] });
    }
    // Staff outside the finance team lose Stock-out only: they keep Estimates.
    expect(navFor('staff', ['sales']).flatMap((s) => s.items).map((i) => i.id)).toContain('estimates');
    for (const id of ['estimates', 'estimate-new', 'estimate-view', 'estimate-print'] as const) {
      expect(ownerOnlyRoutes.has(id), id).toBe(false);
      expect(canOpenRoute('staff', id), id).toBe(true);
      expect(canOpenRoute('karigar', id), id).toBe(false);
      expect(routeTitles[id]).toBeTruthy();
    }
  });
});
