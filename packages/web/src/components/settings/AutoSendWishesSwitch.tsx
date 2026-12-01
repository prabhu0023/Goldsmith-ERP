import { useQuery } from '../../query/use-query';
import { QueryBoundary, cn } from '../ui';
import { settingsQuery } from './settings-queries';
import type { SettingsRead } from './settings-queries';
import { SaveError, type SaveHandle, useSettingSave } from './ShopRules';

/**
 * The switch itself: it always shows the stored value, so after a refusal (staff, EP-13-S7 AC2)
 * it is back where the server has it and the server's sentence shows below it.
 */
export function AutoSendWishesView({ on, handle }: { on: boolean; handle: SaveHandle }) {
  return (
    <div>
      <div className="flex items-center gap-3">
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="Send wishes automatically at 9 am"
          disabled={handle.busy}
          onClick={() => void handle.save(!on)}
          className={cn('relative h-8 w-14 rounded-full border transition disabled:opacity-60', on ? 'border-live bg-live' : 'border-line-2 bg-closed-soft')}
        >
          <span aria-hidden className={cn('absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all', on ? 'left-7' : 'left-0.5')} />
        </button>
        <span className="w-8 text-sm font-semibold text-ink-2">{on ? 'On' : 'Off'}</span>
      </div>
      <SaveError handle={handle} />
    </div>
  );
}

/** "Send wishes automatically at 9 am" for a read the screen already holds (the send time is fixed at 9 am). */
export function AutoSendWishesField({ read }: { read: SettingsRead }) {
  const handle = useSettingSave('autoSendWishes', read.version);
  return <AutoSendWishesView on={read.settings.autoSendWishes} handle={handle} />;
}

/** The server-backed auto-send switch on `wishes` (EP-13-S7). Only the owner may change it; the server checks. */
export function AutoSendWishesSwitch() {
  const query = useQuery(settingsQuery);
  return (
    <QueryBoundary label="auto-send setting" query={query}>
      {query.data && <AutoSendWishesField read={query.data} />}
    </QueryBoundary>
  );
}
