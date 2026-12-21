/*
 * Reveals the server-rendered cookie banner for visitors who have not made a
 * choice yet, without waiting for React to hydrate.
 *
 * The banner markup ships in the HTML, hidden by CSS (.dc-consent-banner in
 * globals.css). This file only looks for the dc_consent cookie and, when there
 * is none, adds `dc-consent-pending` to <html>, which makes the banner visible.
 * It reads nothing else, sets no cookie and loads nothing: what is allowed to
 * load is still decided by src/lib/consent/consent.ts after hydration.
 *
 * An external file rather than an inline script, so the Content-Security-Policy
 * (src/lib/security/csp.ts) needs no change.
 */
(function () {
  try {
    if (!/(?:^|;\s*)dc_consent=/.test(document.cookie)) {
      document.documentElement.classList.add("dc-consent-pending");
    }
  } catch (e) {
    /* Cookies unavailable: React shows the banner after hydration instead. */
  }
})();
