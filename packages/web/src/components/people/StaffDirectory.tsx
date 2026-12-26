import { formatShopTime, ROLE_INFO, TEAM_IDS, TEAM_LABELS } from '@goldsmith/shared';
import type { OperationResult, RoleId, TeamId } from '@goldsmith/shared';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import type { FormEvent } from 'react';
import { type ActionDef, defineAction } from '../../query/action-controller';
import { defineQuery } from '../../query/query-client';
import { useAction } from '../../query/use-action';
import { pagedBoundaryQuery, usePagedQuery } from '../../query/use-paged-query';
import { useQuery } from '../../query/use-query';
import { useNavigation } from '../../shell/navigation';
import { useSession } from '../../shell/session-context';
import { ActionButton, ActionError, Button, Card, DetailDrawer, Field, Input, Notice, PageHeader, QueryBoundary, ReadError, Select, StatusChip } from '../ui';
import type { Tone } from '../ui';
import { consentTimeLabel } from './customer-rows';
import { initialsOf } from './util';
import { drawerNotice, rowActions, statusLabel } from './user-rows';
import type { RowAction, UserRow } from './user-rows';
const roleLabel = (role: RoleId): string => ROLE_INFO.find((r) => r.id === role)?.label ?? role;
const ACTION_LABEL: Record<RowAction, string> = {
  resend: 'Resend activation link',
  deactivate: 'Deactivate',
  reactivate: 'Reactivate',
  unlock: 'Unlock',
};
const statusTone = (u: UserRow): Tone =>
  u.status === 'deactivated' ? 'closed' : u.lockedUntilLocal ? 'stop' : u.status === 'pending_activation' ? 'wait' : 'live';
/** Every write here changes the user list, so the list (and the access review) is read again from the server after it (S7). */
const affectsList = () => [{ op: 'listUsers' }, { op: 'readAccessReview' }];
const resendActivation = defineAction({ op: 'resendActivation', affects: affectsList });
const deactivateUser = defineAction({ op: 'deactivateUser', affects: affectsList });
const reactivateUser = defineAction({ op: 'reactivateUser', affects: affectsList });
const unlockUser = defineAction({ op: 'unlockUser', affects: affectsList });
const updateUserProfile = defineAction({ op: 'updateUserProfile', affects: affectsList });
const updateUserRole = defineAction({ op: 'updateUserRole', affects: affectsList });
export const setUserQc = defineAction({ op: 'setUserQc', affects: affectsList });
export const setUserTeams = defineAction({ op: 'setUserTeams', affects: affectsList });
const linkKarigar = defineAction({ op: 'linkKarigar', affects: affectsList });
const recordAccessReview = defineAction({ op: 'recordAccessReview', affects: () => [{ op: 'readAccessReview' }] });
/** One row button with its own action, so a refusal shows under the button that caused it. */
function RowActionButton<I, R>({ def, input, action }: { def: ActionDef<I, R>; input: I; action: RowAction }) {
  const handle = useAction(def);
  return (
    <div className="flex flex-col items-start gap-1">
      <ActionButton size="sm" variant={action === 'deactivate' ? 'danger' : 'secondary'} busy={handle.busy} onClick={() => void handle.run(input)}>
        {ACTION_LABEL[action]}
      </ActionButton>
      <ActionError refusal={handle.refusal} maybeNotSaved={handle.maybeNotSaved} onRetry={() => void handle.retry()} busy={handle.busy} />
    </div>
  );
}
function RowActionFor({ action, u }: { action: RowAction; u: UserRow }) {
  switch (action) {
    case 'resend':
      return <RowActionButton def={resendActivation} input={{ userId: u.id }} action={action} />;
    case 'deactivate':
      return <RowActionButton def={deactivateUser} input={{ userId: u.id, version: u.version }} action={action} />;
    case 'reactivate':
      return <RowActionButton def={reactivateUser} input={{ userId: u.id, version: u.version }} action={action} />;
    case 'unlock':
      return <RowActionButton def={unlockUser} input={{ userId: u.id }} action={action} />;
  }
}
/** Owner only (EP-05-S11). Every user of the shop from the server, their role, status and actions. */
export function StaffDirectory() {
  const { can } = useSession();
  if (!can('listUsers')) {
    return (
      <div>
        <PageHeader title="Staff" />
        <Card>
          <p className="text-[15px] text-ink-2">Only the owner sees the staff list.</p>
        </Card>
      </div>
    );
  }
  return <UserDirectory />;
}
function UserDirectory() {
  const { go } = useNavigation();
  const { can } = useSession();
  const list = usePagedQuery({ op: 'listUsers', input: {} });
  const [openId, setOpenId] = useState<string | null>(null);
  const users = list.items;
  const open = users.find((u) => u.id === openId) ?? null;
  return (
    <div>
      <PageHeader
        title="Staff"
        subtitle="Their role decides what they land on and what they may do. Every sale they make is counted to them."
        actions={
          <Button variant="primary" icon={<Plus size={16} />} onClick={() => go('staff-new')}>
            Add a staff member
          </Button>
        }
      />
      <QueryBoundary label="staff list" query={pagedBoundaryQuery(list)}>
        {users.length === 0 ? (
          <Card>
            <p className="text-[15px] text-ink-2">No staff yet. Add the first person.</p>
          </Card>
        ) : (
          <ul className="space-y-3">
            {users.map((u) => (
              <li key={u.id}>
                <Card className="flex flex-wrap items-center gap-4">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-closed text-sm font-bold text-white" aria-hidden>
                    {initialsOf(u.name)}
                  </span>
                  <div className="min-w-[12rem] flex-1">
                    <p className="text-[15px] font-semibold text-ink">{u.name}</p>
                    <p className="text-sm text-ink-3">
                      {u.phone} · {u.email}
                      {u.karigarId ? ` · ${u.karigarId}` : ''}
                    </p>
                  </div>
                  <StatusChip tone={u.role === 'owner' ? 'closed' : 'live'} label={roleLabel(u.role)} />
                  {u.canQc && <StatusChip tone="live" label="QC" />}
                  {u.teams.map((team) => (
                    <StatusChip key={team} tone="live" label={TEAM_LABELS[team]} />
                  ))}
                  <StatusChip tone={statusTone(u)} label={statusLabel(u)} />
                  <div className="flex flex-wrap items-start gap-2">
                    {rowActions(u).map((a) => (
                      <RowActionFor key={a} action={a} u={u} />
                    ))}
                    <Button size="sm" variant="ghost" onClick={() => setOpenId(u.id)}>
                      Open
                    </Button>
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </QueryBoundary>
      {list.loadMoreError && (
        <div className="mt-3">
          <ReadError message={list.loadMoreError.message} code={list.loadMoreError.code} onRetry={list.loadMore} />
        </div>
      )}
      {list.loadingMore && <p className="mt-3 text-sm text-ink-3">Loading the staff list…</p>}
      {list.hasMore && !list.loadingMore && !list.loadMoreError && (
        <div className="mt-4">
          <Button onClick={list.loadMore}>Load more</Button>
        </div>
      )}
      {open && <UserDrawer key={open.id} user={open} onClose={() => setOpenId(null)} />}
      {can('readAccessReview') && <AccessReview />}
    </div>
  );
}
type ReviewUser = OperationResult<'readAccessReview'>['users'][number];
/** "21 Nov 2026" in shop time, from a UTC instant. */
const shopDateLabel = (iso: string): string => consentTimeLabel(formatShopTime(Date.parse(iso))).split(',')[0];
/**
 * The access review (EP-39-S12), owner only: everyone who can still sign in, with their last
 * sign-in ("Never" when they have not), a Deactivate button (the same operation as the list's,
 * which ends their sessions at once) and "Mark review done". The users deactivated here leave the
 * list, so they are kept and sent with the reviewed users to be counted.
 */
function AccessReview() {
  const review = useQuery(defineQuery({ op: 'readAccessReview', input: {} }));
  return (
    <section className="mt-8" aria-label="Access review">
      <h2 className="mb-1 text-lg font-semibold text-ink">Access review</h2>
      <QueryBoundary label="access review" query={review}>
        {review.data && <AccessReviewBody data={review.data} />}
      </QueryBoundary>
    </section>
  );
}
function AccessReviewBody({ data }: { data: OperationResult<'readAccessReview'> }) {
  const [deactivatedHere, setDeactivatedHere] = useState<string[]>([]);
  const done = useAction(recordAccessReview);
  const reviewedUserIds = [...new Set([...data.users.map((u) => u.id), ...deactivatedHere])];
  return (
    <div className="space-y-3">
      <p className="text-sm text-ink-3">
        {data.dueAtLocal ? `Next review due ${consentTimeLabel(data.dueAtLocal).split(',')[0]}.` : 'No review is due yet.'}
        {data.lastDoneAt ? ` Last done ${shopDateLabel(data.lastDoneAt)}.` : ''} Check who can sign in and deactivate anyone who should not.
      </p>
      <ul className="space-y-2">
        {data.users.map((u) => (
          <li key={u.id}>
            <ReviewRow user={u} onDeactivated={() => setDeactivatedHere((ids) => [...ids, u.id])} />
          </li>
        ))}
      </ul>
      <div className="flex flex-col items-start gap-1">
        <ActionButton variant="primary" busy={done.busy} disabled={reviewedUserIds.length === 0} onClick={() => void done.run({ reviewedUserIds })}>
          Mark review done
        </ActionButton>
        <ActionError refusal={done.refusal} maybeNotSaved={done.maybeNotSaved} onRetry={() => void done.retry()} busy={done.busy} />
      </div>
    </div>
  );
}
function ReviewRow({ user, onDeactivated }: { user: ReviewUser; onDeactivated: () => void }) {
  const deactivate = useAction(deactivateUser);
  const run = () =>
    void deactivate.run({ userId: user.id, version: user.version, reason: 'Access review' }).then((result) => {
      if (result.ok) onDeactivated();
    });
  return (
    <Card className="flex flex-wrap items-center gap-4">
      <div className="min-w-[12rem] flex-1">
        <p className="text-[15px] font-semibold text-ink">{user.name}</p>
        <p className="text-sm text-ink-3">
          {roleLabel(user.role)} · Last sign-in {user.lastSignInLocal ? consentTimeLabel(user.lastSignInLocal) : 'Never'} · Added {shopDateLabel(user.createdAt)}
        </p>
      </div>
      <div className="flex flex-col items-start gap-1">
        <ActionButton size="sm" variant="danger" busy={deactivate.busy} onClick={run}>
          Deactivate
        </ActionButton>
        <ActionError refusal={deactivate.refusal} maybeNotSaved={deactivate.maybeNotSaved} onRetry={() => void deactivate.retry()} busy={deactivate.busy} />
      </div>
    </Card>
  );
}
const DRAWER_FIELDS = ['name', 'phone', 'email', 'karigarId'];
type Refusal = { message: string; field?: string } | null;
const onField = (refusal: Refusal, field: string) => (refusal?.field === field ? refusal.message : undefined);
/** A refusal that names a form field shows on that field; any other shows beside the form's button. */
const besideButton = (refusal: Refusal) => (refusal && !DRAWER_FIELDS.includes(refusal.field ?? '') ? refusal : null);
/**
 * Edit one user: name, phone, email (S5), role (S6) and the karigar link (S13). The drawer is keyed
 * by the user's id only. It keeps what was typed and sends the version it was opened with, so a
 * change by someone else gets the server's conflict sentence and a refetched row (EP-08-S9 AC3).
 */
function UserDrawer({ user, onClose }: { user: UserRow; onClose: () => void }) {
  const [openedVersion] = useState(user.version);
  const [name, setName] = useState(user.name);
  const [phone, setPhone] = useState(user.phone);
  const [email, setEmail] = useState(user.email);
  const [role, setRole] = useState<RoleId>(user.role);
  const [roleKarigar, setRoleKarigar] = useState('');
  const [linkCode, setLinkCode] = useState(user.karigarId ?? '');
  const profile = useAction(updateUserProfile);
  const roleChange = useAction(updateUserRole);
  const qcChange = useAction(setUserQc);
  const [canQc, setCanQc] = useState(user.canQc);
  const teamsChange = useAction(setUserTeams);
  const [teams, setTeams] = useState<TeamId[]>([...user.teams]);
  const link = useAction(linkKarigar);
  const closeWhenSaved = (result: { ok: boolean }) => {
    if (result.ok) onClose();
  };
  const saveProfile = (e: FormEvent) => {
    e.preventDefault();
    void profile.run({ userId: user.id, version: openedVersion, name, phone, email }).then(closeWhenSaved);
  };
  const saveRole = (e: FormEvent) => {
    e.preventDefault();
    const karigarId = role === 'karigar' && roleKarigar.trim() ? { karigarId: roleKarigar.trim() } : {};
    void roleChange.run({ userId: user.id, version: openedVersion, role, ...karigarId }).then(closeWhenSaved);
  };
  const saveQc = (e: FormEvent) => {
    e.preventDefault();
    void qcChange.run({ userId: user.id, version: openedVersion, canQc }).then(closeWhenSaved);
  };
  const saveTeams = (e: FormEvent) => {
    e.preventDefault();
    void teamsChange.run({ userId: user.id, version: openedVersion, teams }).then(closeWhenSaved);
  };
  const saveLink = (e: FormEvent) => {
    e.preventDefault();
    void link.run({ userId: user.id, version: openedVersion, karigarId: linkCode.trim() }).then(closeWhenSaved);
  };
  const changed = drawerNotice(openedVersion, user.version);
  return (
    <DetailDrawer open onClose={onClose} title={user.name} subtitle={`${roleLabel(user.role)} · ${statusLabel(user)}`}>
      {changed && (
        <div className="mb-4">
          <Notice tone="wait">{changed}</Notice>
        </div>
      )}
      <form onSubmit={saveProfile} className="mb-6 space-y-3">
        <Field label="Name" error={onField(profile.refusal, 'name')}>
          <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" />
        </Field>
        <Field label="Phone" error={onField(profile.refusal, 'phone')}>
          <Input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" />
        </Field>
        <Field label="Email" error={onField(profile.refusal, 'email')}>
          <Input value={email} onChange={(e) => setEmail(e.target.value)} type="email" autoComplete="off" />
        </Field>
        <ActionButton type="submit" variant="primary" busy={profile.busy}>
          Save details
        </ActionButton>
        <ActionError refusal={besideButton(profile.refusal)} maybeNotSaved={profile.maybeNotSaved} onRetry={() => void profile.retry().then(closeWhenSaved)} busy={profile.busy} />
      </form>
      <form onSubmit={saveRole} className="mb-6 space-y-3">
        <Field label="Role">
          <Select value={role} onChange={(e) => setRole(e.target.value as RoleId)}>
            {ROLE_INFO.map((r) => (
              <option key={r.id} value={r.id}>
                {r.label}
              </option>
            ))}
          </Select>
        </Field>
        {role === 'karigar' && user.role !== 'karigar' && (
          <Field label="Karigar code" hint="The karigar record this user is, e.g. KG-04." error={onField(roleChange.refusal, 'karigarId')}>
            <Input value={roleKarigar} onChange={(e) => setRoleKarigar(e.target.value)} autoComplete="off" />
          </Field>
        )}
        <ActionButton type="submit" busy={roleChange.busy} disabled={role === user.role}>
          Change the role
        </ActionButton>
        <ActionError refusal={besideButton(roleChange.refusal)} maybeNotSaved={roleChange.maybeNotSaved} onRetry={() => void roleChange.retry().then(closeWhenSaved)} busy={roleChange.busy} />
      </form>
      {user.role === 'staff' && (
        <form onSubmit={saveQc} className="mb-6 space-y-3">
          <label className="flex min-h-11 items-center gap-3 text-[15px] text-ink">
            <input type="checkbox" className="h-5 w-5" checked={canQc} onChange={(e) => setCanQc(e.target.checked)} />
            Does the QC check
          </label>
          <p className="text-sm text-ink-3">Checks each piece before the parcel is matched. They stay staff and can still tag. The owner can always check.</p>
          <ActionButton type="submit" busy={qcChange.busy} disabled={canQc === user.canQc}>
            Save QC setting
          </ActionButton>
          <ActionError refusal={besideButton(qcChange.refusal)} maybeNotSaved={qcChange.maybeNotSaved} onRetry={() => void qcChange.retry().then(closeWhenSaved)} busy={qcChange.busy} />
        </form>
      )}
      {user.role === 'staff' && (
        <form onSubmit={saveTeams} className="mb-6 space-y-3">
          <fieldset className="space-y-1">
            <legend className="text-[15px] font-semibold text-ink">Teams</legend>
            {TEAM_IDS.map((id) => (
              <label key={id} className="flex min-h-11 items-center gap-3 text-[15px] text-ink">
                <input
                  type="checkbox"
                  className="h-5 w-5"
                  checked={teams.includes(id)}
                  onChange={(e) => setTeams((now) => (e.target.checked ? [...now, id] : now.filter((t) => t !== id)))}
                />
                {TEAM_LABELS[id]}
              </label>
            ))}
          </fieldset>
          <p className="text-sm text-ink-3">Only the finance team takes pieces out of stock. They stay staff and keep everything else staff do. The owner is in every team.</p>
          <ActionButton type="submit" busy={teamsChange.busy} disabled={TEAM_IDS.every((id) => teams.includes(id) === user.teams.includes(id))}>
            Save teams
          </ActionButton>
          <ActionError refusal={besideButton(teamsChange.refusal)} maybeNotSaved={teamsChange.maybeNotSaved} onRetry={() => void teamsChange.retry().then(closeWhenSaved)} busy={teamsChange.busy} />
        </form>
      )}
      {user.role === 'karigar' && (
        <form onSubmit={saveLink} className="space-y-3">
          <Field label="Linked karigar code" error={onField(link.refusal, 'karigarId')}>
            <Input value={linkCode} onChange={(e) => setLinkCode(e.target.value)} autoComplete="off" />
          </Field>
          <ActionButton type="submit" busy={link.busy} disabled={!linkCode.trim()}>
            Link karigar
          </ActionButton>
          <ActionError refusal={besideButton(link.refusal)} maybeNotSaved={link.maybeNotSaved} onRetry={() => void link.retry().then(closeWhenSaved)} busy={link.busy} />
        </form>
      )}
    </DetailDrawer>
  );
}
