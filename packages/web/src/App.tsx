import { AuthGate } from './auth/AuthGate';
import { SignedInApp } from './shell/SignedInApp';
import { isShowcasePath, PublicShowcase } from './showcase/PublicShowcase';
/**
 * The public showcase page (EP-34-S14b) is shown before the sign-in gate: it needs no session, so
 * it never calls Read Current Session and never starts the live stream or the client reports.
 */
export default function App() {
  if (isShowcasePath(window.location.pathname)) return <PublicShowcase />;
  return <AuthGate>{(session, actions) => <SignedInApp key={session.user.userId} session={session} actions={actions} />}</AuthGate>;
}
