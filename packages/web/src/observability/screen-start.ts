/**
 * Where a screen-load timing starts (EP-37-S8). The first screen of a page counts from the page
 * load (0) only when the session was restored on load. Once a sign-in, forgot-password or link
 * screen has been shown, or the page-load start has been used, a screen counts from its own
 * route change, so the time spent signing in is never measured as screen load.
 */
export interface ScreenStart {
  /** A signed-out screen was shown: the page load no longer starts any screen timing. */
  passPageLoad(): void;
  /** The start of a signed-in app's first screen: 0 once per page when restored on load, else now(). */
  firstScreen(now: () => number): number;
}
export function createScreenStart(): ScreenStart {
  let fromPageLoad = true;
  return {
    passPageLoad() {
      fromPageLoad = false;
    },
    firstScreen(now) {
      const start = fromPageLoad ? 0 : now();
      fromPageLoad = false;
      return start;
    },
  };
}
/** The page's one ScreenStart, shared by the auth gate and ScreenTiming. */
export const screenStart = createScreenStart();
