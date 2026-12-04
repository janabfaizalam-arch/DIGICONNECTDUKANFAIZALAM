/**
 * Who an application belongs to.
 *
 * An application does not carry the customer's name in a column. The name
 * lives in `customer_details` or `form_data`, both `jsonb`, and which of the
 * two holds it depends on how the application was created. Of the 237
 * applications in production, every single one resolves through the chain
 * below; 221 have it in `customer_details`, all 237 have it in `form_data`.
 *
 * ## Why this is a module and not a local function
 *
 * `applications.customer_name` DOES NOT EXIST. It has never existed. Reading
 * `row.customer_name` here is harmless — it is a property read on a plain
 * object, so a row without the key simply falls through to the next option.
 * Naming it in a PostgREST `.select()` is not harmless: PostgREST rejects the
 * whole query, and a caller that renders `(result.data ?? [])` turns that
 * rejection into an empty list.
 *
 * That is exactly what happened on the admin dashboard. Two widgets selected
 * `customer_name`, both queries failed, and the UI reported "No applications
 * in this period" while 237 applications sat in the table — on the same screen
 * as a stat card correctly reading 18, because that one counted through a
 * different query.
 *
 * So the rule is: resolve the name through this module, and never name
 * `customer_name` in a select. One place to read it from means one place for
 * that mistake to be caught.
 */

type Row = Record<string, unknown>;

/** A jsonb column arrives as an object, null, or (defensively) something else. */
function asObject(value: unknown): Row {
  return typeof value === "object" && value !== null ? (value as Row) : {};
}

/**
 * The customer's name, or "Not available".
 *
 * `row.customer_name` stays last in the chain for rows that carry it from a
 * join or an in-memory shape. It must not be requested from the database.
 */
export function customerNameFromApplication(row: Row): string {
  const details = asObject(row.customer_details);
  const form = asObject(row.form_data);
  return String(details.name ?? form.name ?? row.customer_name ?? "Not available").trim() || "Not available";
}

/** The customer's mobile as the last ten digits, or an empty string. */
export function customerMobileFromApplication(row: Row): string {
  const details = asObject(row.customer_details);
  const form = asObject(row.form_data);
  const digits = String(details.mobile ?? row.customer_mobile ?? form.mobile ?? "").replace(/\D/g, "");
  return digits.length > 10 ? digits.slice(-10) : digits;
}

/**
 * The columns a query must select for the helpers above to work.
 *
 * Spread this into a select instead of listing the columns by hand, so no
 * caller re-introduces `customer_name` and breaks its own query.
 */
export const APPLICATION_IDENTITY_COLUMNS = "customer_details, form_data" as const;
