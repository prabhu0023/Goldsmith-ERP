import { useCallback, useSyncExternalStore } from 'react';
import { settingsQuery } from '../components/settings/settings-queries';
import { useOptionalQuery } from '../query/QueryProvider';
import { useOptionalSession } from './session-context';

const NO_SNAPSHOT = null;
const nothing = () => {};

/**
 * Whether rupee figures show: the shop's `pricingEnabled` from Read Settings (EP-13-S9). False
 * outside the signed-in shell, for a karigar (who may not read the settings), with no query cache
 * and until the settings have arrived, so the ValueSlot stays dark rather than flash. A
 * "Setting changed" event refetches the settings, so the sockets fill or collapse on their own.
 */
export function usePricingEnabled(): boolean {
  return useSettingsFlag('pricingEnabled');
}

/**
 * Whether the shop uses the metal pool: `metalPoolEnabled` from Read Settings. False under the
 * same conditions as pricing, so the pool screens, tiles and lines stay hidden rather than flash.
 */
export function useMetalPoolEnabled(): boolean {
  return useSettingsFlag('metalPoolEnabled');
}

function useSettingsFlag(key: 'pricingEnabled' | 'metalPoolEnabled'): boolean {
  const client = useOptionalQuery()?.client ?? null;
  const session = useOptionalSession();
  const reads = client !== null && session !== null && session.role !== 'karigar' && session.can('readSettings');
  const subscribe = useCallback(
    (listener: () => void) => (reads && client ? client.subscribe(settingsQuery, listener) : nothing),
    [client, reads],
  );
  const getSnapshot = () => (reads && client ? client.getSnapshot(settingsQuery) : NO_SNAPSHOT);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
  return snapshot?.data?.settings[key] === true;
}
