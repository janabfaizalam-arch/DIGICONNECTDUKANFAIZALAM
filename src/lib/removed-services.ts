/**
 * Services taken off the portal for good. Their URLs 404, they never sync with
 * a Google Sheet, and the WhatsApp journey does not offer them — even if a
 * database row is switched back on by mistake.
 *
 * CM KAMAL Yojana: the team works from its own Google Sheet only (Dec 2026).
 */
export const REMOVED_SERVICE_SLUGS: ReadonlySet<string> = new Set(["cm-kamal-yojana"]);

export function isRemovedServiceSlug(slug: unknown): boolean {
  return typeof slug === "string" && REMOVED_SERVICE_SLUGS.has(slug.trim().toLowerCase());
}
