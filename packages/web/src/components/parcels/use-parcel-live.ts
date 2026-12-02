import { entityChannel, type LiveClient } from '@goldsmith/shared';
import { useContext, useEffect, useRef } from 'react';
import { LiveContext } from '../../live/use-live';
import { useConnection } from '../../query/use-connection';
/**
 * Puts the stream on `parcel:<code>` so `tag.saved` and `parcel.stopped` reach a screen that does
 * not join presence (the check screen, EP-21-S8, S9, S13 AC2); returns the unsubscribe.
 */
export function followParcelChannel(client: Pick<LiveClient, 'subscribe' | 'unsubscribe'>, parcelId: string): () => void {
  const channel = entityChannel('parcel', parcelId);
  client.subscribe(channel);
  return () => client.unsubscribe(channel);
}
/** Follows the parcel's channel while mounted (see `followParcelChannel`). */
export function useParcelChannel(parcelId: string) {
  const client = useContext(LiveContext);
  useEffect(() => (parcelId ? followParcelChannel(client, parcelId) : undefined), [client, parcelId]);
}
/**
 * Reads again once the connection is back after a cut. Events on an entity channel (tag.saved on
 * `parcel:<code>`) sent while the stream was cut are not replayed, so a parcel screen refetches
 * itself (EP-21-S11 AC4).
 */
export function useRefetchWhenBack(refetch: () => Promise<boolean>) {
  const { state } = useConnection();
  const dropped = useRef(false);
  useEffect(() => {
    if (state === 'reconnecting' || state === 'offline') dropped.current = true;
    else if (state === 'connected' && dropped.current) {
      dropped.current = false;
      void refetch();
    }
  }, [state, refetch]);
}
