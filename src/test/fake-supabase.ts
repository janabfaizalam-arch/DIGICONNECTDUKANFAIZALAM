/**
 * An in-memory stand-in for the Supabase service-role client, for running real
 * route handlers in tests.
 *
 * It really applies the filters a route builds — eq, neq, in, is, or(a.eq.x,…)
 * — to the rows it holds, so a route that forgets an ownership filter returns
 * another customer's row here exactly as it would against Postgres. It does
 * NOT apply RLS: the routes use the service role, which bypasses RLS, so their
 * own filters are the only protection and that is what these tests exercise.
 */

type Row = Record<string, unknown>;

/**
 * Numbers compare as numbers (a missing value counts as 0, as before); anything
 * else — ISO timestamps above all — compares as text, which orders ISO dates
 * correctly.
 */
function compare(cell: unknown, value: string | number): number {
  const a = Number(cell ?? 0);
  const b = Number(value);
  if (Number.isFinite(a) && Number.isFinite(b) && (typeof value === "number" || String(value).trim() !== "")) {
    return a === b ? 0 : a < b ? -1 : 1;
  }
  const x = String(cell ?? "");
  const y = String(value);
  return x === y ? 0 : x < y ? -1 : 1;
}
type Filter = (row: Row) => boolean;

export type FakeStorageObject = { bucket: string; path: string; body: Uint8Array; contentType?: string };

export class FakeSupabase {
  tables: Record<string, Row[]>;
  storageObjects: FakeStorageObject[] = [];
  signedUrls: { bucket: string; path: string; expiresIn: number }[] = [];
  private idCounter = 0;

  constructor(tables: Record<string, Row[]> = {}) {
    this.tables = structuredClone(tables);
  }

  from(table: string) {
    this.tables[table] ??= [];
    return new Query(this, table);
  }

  nextId() {
    this.idCounter += 1;
    return `00000000-0000-4000-8000-${String(this.idCounter).padStart(12, "0")}`;
  }

  rpc() {
    return Promise.resolve({ data: null, error: { code: "PGRST202", message: "rpc not available in fake" } });
  }

  storage = {
    from: (bucket: string) => ({
      upload: async (path: string, body: Blob | Uint8Array, opts?: { contentType?: string; upsert?: boolean }) => {
        if (!opts?.upsert && this.storageObjects.some((o) => o.bucket === bucket && o.path === path)) {
          return { data: null, error: { message: "The resource already exists" } };
        }
        const bytes = body instanceof Uint8Array ? body : new Uint8Array(await (body as Blob).arrayBuffer());
        this.storageObjects.push({ bucket, path, body: bytes, contentType: opts?.contentType });
        return { data: { path }, error: null };
      },
      download: async (path: string) => {
        const object = this.storageObjects.find((o) => o.bucket === bucket && o.path === path);
        if (!object) return { data: null, error: { message: "Object not found" } };
        return { data: new Blob([object.body as BlobPart]), error: null };
      },
      createSignedUrl: async (path: string, expiresIn: number) => {
        this.signedUrls.push({ bucket, path, expiresIn });
        return { data: { signedUrl: `https://storage.test/${bucket}/${path}?token=t&exp=${expiresIn}` }, error: null };
      },
      remove: async (paths: string[]) => {
        this.storageObjects = this.storageObjects.filter((o) => !(o.bucket === bucket && paths.includes(o.path)));
        return { data: paths, error: null };
      },
      getPublicUrl: (path: string) => ({ data: { publicUrl: `https://storage.test/public/${bucket}/${path}` } }),
    }),
  };
}

class Query implements PromiseLike<{ data: unknown; error: unknown; count?: number }> {
  private filters: Filter[] = [];
  private op: "select" | "insert" | "update" | "delete" | "upsert" = "select";
  private payload: Row[] = [];
  private returning = false;
  private cardinality: "one" | "maybe" | null = null;
  private limitN: number | null = null;
  private countOnly = false;

  constructor(private db: FakeSupabase, private table: string) {}

  select(_columns?: string, options?: { count?: string; head?: boolean }) {
    if (this.op === "select") this.op = "select";
    else this.returning = true;
    if (options?.head) this.countOnly = true;
    return this;
  }
  gte(column: string, value: string | number) {
    this.filters.push((row) => String(row[column] ?? "") >= String(value));
    return this;
  }
  gt(column: string, value: string | number) {
    this.filters.push((row) => compare(row[column], value) > 0);
    return this;
  }
  lte(column: string, value: string | number) {
    this.filters.push((row) => String(row[column] ?? "") <= String(value));
    return this;
  }
  lt(column: string, value: string | number) {
    this.filters.push((row) => compare(row[column], value) < 0);
    return this;
  }
  not(column: string, operator: string, value: unknown) {
    if (operator === "in") {
      // PostgREST list syntax: "(a,b,c)"
      const list = String(value).replace(/^\(|\)$/g, "").split(",").map((v) => v.trim());
      this.filters.push((row) => !list.includes(String(row[column])));
      return this;
    }
    if (operator !== "eq") throw new Error("fake not() supports eq and in only");
    this.filters.push((row) => row[column] !== value);
    return this;
  }
  insert(rows: Row | Row[]) {
    this.op = "insert";
    this.payload = (Array.isArray(rows) ? rows : [rows]).map((r) => ({ id: this.db.nextId(), ...r }));
    return this;
  }
  upsert(rows: Row | Row[]) {
    this.op = "upsert";
    this.payload = Array.isArray(rows) ? rows : [rows];
    return this;
  }
  update(values: Row) {
    this.op = "update";
    this.payload = [values];
    return this;
  }
  delete() {
    this.op = "delete";
    return this;
  }
  eq(column: string, value: unknown) {
    this.filters.push((row) => row[column] === value);
    return this;
  }
  neq(column: string, value: unknown) {
    this.filters.push((row) => row[column] !== value);
    return this;
  }
  in(column: string, values: unknown[]) {
    this.filters.push((row) => values.includes(row[column]));
    return this;
  }
  is(column: string, value: unknown) {
    this.filters.push((row) => (row[column] ?? null) === value);
    return this;
  }
  ilike(column: string, pattern: string) {
    const re = new RegExp(`^${pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*")}$`, "i");
    this.filters.push((row) => re.test(String(row[column] ?? "")));
    return this;
  }
  /** PostgREST `or` with `col.eq.value` or `col.ilike.%val%` terms. */
  or(expression: string) {
    const terms = expression.split(",").map((term) => {
      const [column, operator, ...rest] = term.split(".");
      const val = rest.join(".");
      return { column, operator, value: val };
    });
    this.filters.push((row) =>
      terms.some((t) => {
        if (t.operator === "ilike") {
          const re = new RegExp(`^${t.value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").replace(/%/g, ".*")}$`, "i");
          return re.test(String(row[t.column] ?? ""));
        }
        return String(row[t.column]) === t.value;
      }),
    );
    return this;
  }
  private orderCol: string | null = null;
  private orderAsc = true;

  order(column: string, opts?: { ascending?: boolean }) {
    this.orderCol = column;
    this.orderAsc = opts?.ascending !== false;
    return this;
  }
  range() {
    return this;
  }
  limit(n: number) {
    this.limitN = n;
    return this;
  }
  maybeSingle() {
    this.cardinality = "maybe";
    return this;
  }
  single() {
    this.cardinality = "one";
    return this;
  }

  then<T1 = { data: unknown; error: unknown }, T2 = never>(
    onfulfilled?: ((value: { data: unknown; error: unknown }) => T1 | PromiseLike<T1>) | null,
    onrejected?: ((reason: unknown) => T2 | PromiseLike<T2>) | null,
  ): PromiseLike<T1 | T2> {
    return Promise.resolve(this.execute()).then(onfulfilled, onrejected);
  }

  private matching() {
    const rows = this.db.tables[this.table] || [];
    let matched = rows.filter((row) => this.filters.every((f) => f(row)));
    if (this.orderCol) {
      const col = this.orderCol;
      const asc = this.orderAsc;
      matched = matched.slice().sort((a, b) => {
        const valA = a[col];
        const valB = b[col];
        if (valA === valB) return 0;
        if (valA == null) return asc ? -1 : 1;
        if (valB == null) return asc ? 1 : -1;
        return asc ? (valA < valB ? -1 : 1) : (valA > valB ? -1 : 1);
      });
    }
    return matched;
  }

  private execute(): { data: unknown; error: unknown; count?: number } {
    if (this.countOnly) return { data: null, error: null, count: this.matching().length };
    let result: Row[];
    if (this.op === "insert") {
      const existingRows = this.db.tables[this.table] || [];
      for (const row of this.payload) {
        if (this.table === "whatsapp_messages" && row.idempotency_key && existingRows.some((r) => r.idempotency_key === row.idempotency_key)) {
          return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint idx_whatsapp_messages_idempotency_key" } };
        }
        if (this.table === "whatsapp_messages" && row.meta_message_id && existingRows.some((r) => r.meta_message_id === row.meta_message_id)) {
          return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint whatsapp_messages_meta_msg_id_idx" } };
        }
        if (this.table === "whatsapp_message_events" && row.meta_message_id && row.event_type && existingRows.some((r) => r.meta_message_id === row.meta_message_id && r.event_type === row.event_type)) {
          return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint whatsapp_message_events_dedupe_key" } };
        }
        if (this.table === "whatsapp_bot_interactions" && row.inbound_meta_message_id && existingRows.some((r) => r.inbound_meta_message_id === row.inbound_meta_message_id)) {
          return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint whatsapp_bot_interactions_inbound_key" } };
        }
        if (this.table === "whatsapp_webhook_events" && row.payload_sha256 && existingRows.some((r) => r.payload_sha256 === row.payload_sha256)) {
          return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint whatsapp_webhook_events_payload_sha256_key" } };
        }
        if (this.table === "whatsapp_conversations" && row.wa_id && existingRows.some((r) => r.wa_id === row.wa_id)) {
          return { data: null, error: { code: "23505", message: "duplicate key value violates unique constraint whatsapp_conversations_wa_id_key" } };
        }
      }
      this.db.tables[this.table].push(...this.payload);
      result = this.payload;
    } else if (this.op === "upsert") {
      for (const row of this.payload) {
        const existing = this.db.tables[this.table].find((r) => r.id !== undefined && r.id === row.id);
        if (existing) Object.assign(existing, row);
        else this.db.tables[this.table].push({ id: this.db.nextId(), ...row });
      }
      result = this.payload;
    } else if (this.op === "update") {
      result = this.matching();
      for (const row of result) Object.assign(row, this.payload[0]);
    } else if (this.op === "delete") {
      result = this.matching();
      this.db.tables[this.table] = this.db.tables[this.table].filter((r) => !result.includes(r));
    } else {
      result = this.matching();
    }
    if (this.limitN !== null) result = result.slice(0, this.limitN);

    if (this.cardinality === "one") {
      if (result.length !== 1) return { data: null, error: { code: "PGRST116", message: "not exactly one row" } };
      return { data: structuredClone(result[0]), error: null };
    }
    if (this.cardinality === "maybe") {
      return { data: result[0] ? structuredClone(result[0]) : null, error: null };
    }
    return { data: structuredClone(result), error: null };
  }
}
