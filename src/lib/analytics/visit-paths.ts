/**
 * Which paths are staff panels or signed-in pages, for the visit counter.
 *
 * Split out of ./visit.ts because the browser-side tracker
 * (src/components/analytics/visit-tracker.tsx) needs these two checks, and
 * visit.ts imports Node's `crypto` for its visitor hashes. Bundled for the
 * browser, that one import added the full crypto polyfill — about 100 KB
 * gzipped — to the JavaScript of every page. Keep this file free of imports.
 */

/**
 * The panels our own people work in.
 *
 * Before this existed, the admin panel was 40% of every "visit" — the owner
 * and staff refreshing their own dashboard were the site's biggest audience.
 * A tab that opens one of these is ours, and nothing it does is a visitor.
 */
const STAFF_PATH = /^\/(admin|admin-login|dc-partner|ap|agent|agent-login|digi-partner\/login)(\/|$)/;

export function isStaffPath(path: string): boolean {
  return STAFF_PATH.test(path);
}

/**
 * Pages behind a sign-in: a customer's own dashboard, the panels, the auth
 * hand-offs. The person is real, but "which page did they open" is not the
 * question the visitor panel asks about them.
 */
// The customer sign-in and sign-up pages stay public: they are where a
// visitor becomes a customer, which is worth seeing.
const PRIVATE_PATH =
  /^\/(customer(?!\/(login|signup|forgot-password|reset-password)(\/|$))|dashboard|notifications|auth|unauthorized|invoice)(\/|$)/;

export function isPrivatePath(path: string): boolean {
  return isStaffPath(path) || PRIVATE_PATH.test(path);
}
