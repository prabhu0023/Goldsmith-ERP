import { useEffect, useRef } from 'react';
import type { RouteId } from '../nav';
import { useQueryClient } from '../query/QueryProvider';
import { useNavigation } from '../shell/navigation';
import { screenStart } from './screen-start';
import { startScreenTiming, type TimingReporter } from './timing-reporter';
const performanceNow = () => performance.now();
const animationFrame = (fn: () => void) => void requestAnimationFrame(() => fn());
/**
 * Screen load timing (EP-37-S8): on each route change, the time from the change (for the first
 * screen, from the page load when the session was restored on load, see screen-start) until the screen's data is in and it has been painted. Renders
 * nothing; mount it after the shell so the screen's queries have started when it waits.
 */
export function ScreenTiming({ reporter, onRoute }: { reporter: TimingReporter; onRoute?: (routeId: RouteId) => void }) {
  const { route } = useNavigation();
  const queries = useQueryClient();
  const first = useRef(true);
  useEffect(() => {
    onRoute?.(route.id);
    const start = first.current ? screenStart.firstScreen(performanceNow) : performanceNow();
    first.current = false;
    return startScreenTiming({
      routeId: route.id,
      start,
      whenIdle: () => queries.whenIdle(),
      frame: animationFrame,
      now: performanceNow,
      report: (id, ms) => reporter.screenLoad(id, ms),
    });
  }, [route, queries, reporter, onRoute]);
  return null;
}
