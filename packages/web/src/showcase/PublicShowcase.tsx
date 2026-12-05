import { BROADCAST_MESSAGES, BROADCAST_SENDER_NAME } from '@goldsmith/shared';
import { useEffect, useState } from 'react';
import { isShowcasePath, readPublicShowcase, type ShowcaseAnswer, takeShowcaseToken } from './public-showcase-api';
export { isShowcasePath };
type Piece = Extract<ShowcaseAnswer, { kind: 'ok' }>['pieces'][number];
export const TRY_AGAIN_LINE = 'The showcase could not be loaded. Check your connection and try again.';
/** "22K · Kundan": purity and style, whichever the piece has. */
export const pieceFacts = (p: Pick<Piece, 'purity' | 'style'>): string => [p.purity, p.style].filter((f): f is string => f !== null && f !== '').join(' · ');
/** "Pure gold 41.5900 g". */
export const pureGoldText = (g: string): string => `Pure gold ${g} g`;
/**
 * The page a customer opens from the WhatsApp link (EP-34-S14b): `/showcase#t=<token>`. It needs no
 * sign-in and has no navigation. It makes one plain call (no session, no live stream, no store),
 * shows a card per piece (photo, name, purity · style, pure gold) and never a price, or says the
 * showcase is no longer available. The token is read once and the fragment is dropped from the
 * address bar.
 */
export function PublicShowcase() {
  const [token] = useState(() => takeShowcaseToken(window.location, window.history));
  const [answer, setAnswer] = useState<ShowcaseAnswer | null>(null);
  const [attempt, setAttempt] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` re-runs the read for Try again
  useEffect(() => {
    let live = true;
    setAnswer(null);
    void readPublicShowcase(token).then((a) => {
      if (live) setAnswer(a);
    });
    return () => {
      live = false;
    };
  }, [token, attempt]);
  return <ShowcaseView answer={answer} onRetry={() => setAttempt((n) => n + 1)} />;
}
/** The page for an answer (null while it loads). */
export function ShowcaseView({ answer, onRetry }: { answer: ShowcaseAnswer | null; onRetry: () => void }) {
  return (
    <div className="min-h-screen bg-paper">
      <header className="border-b border-line bg-surface px-4 py-4 text-center">
        <h1 className="text-lg font-semibold text-ink">{BROADCAST_SENDER_NAME}</h1>
      </header>
      <main className="mx-auto max-w-xl px-4 py-6">
        {answer === null && <p className="text-center text-[15px] text-ink-3">Opening the showcase…</p>}
        {answer?.kind === 'gone' && <p className="rounded-xl border border-line bg-surface p-6 text-center text-[15px] text-ink-2">{answer.message}</p>}
        {answer?.kind === 'error' && (
          <div className="rounded-xl border border-line bg-surface p-6 text-center">
            <p className="mb-4 text-[15px] text-ink-2">{TRY_AGAIN_LINE}</p>
            <button type="button" onClick={onRetry} className="min-h-14 rounded-xl bg-gold px-6 text-base font-semibold text-ink">
              Try again
            </button>
          </div>
        )}
        {answer?.kind === 'ok' &&
          (answer.pieces.length === 0 ? (
            <p className="rounded-xl border border-line bg-surface p-6 text-center text-[15px] text-ink-2">{BROADCAST_MESSAGES.noneInStock}</p>
          ) : (
            <ul className="space-y-4">
              {answer.pieces.map((p, i) => (
                // The list has no ids to key on (the page never learns them); order is stable for one read.
                // biome-ignore lint/suspicious/noArrayIndexKey: see above
                <li key={i} className="overflow-hidden rounded-2xl border border-line bg-surface">
                  {p.photoUrl && <img src={p.photoUrl} alt={p.name} className="h-64 w-full object-cover" />}
                  <div className="space-y-1 p-4">
                    <p className="text-[17px] font-semibold text-ink">{p.name}</p>
                    {pieceFacts(p) && <p className="text-[15px] text-ink-3">{pieceFacts(p)}</p>}
                    <p className="pt-1 font-mono text-lg font-semibold tabular text-ink">{pureGoldText(p.pureGoldG)}</p>
                  </div>
                </li>
              ))}
            </ul>
          ))}
      </main>
    </div>
  );
}
