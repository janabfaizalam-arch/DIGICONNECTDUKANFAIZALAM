import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const sql = readFileSync(join(process.cwd(), "supabase/migrations/20261211140000_whatsapp_flows.sql"), "utf8");

describe("whatsapp flows migration", () => {
  it("only creates new tables and documents a rollback", () => {
    expect(sql).toMatch(/-- ROLLBACK:/);
    const statements = sql.split("\n").filter((l) => /^\s*(alter|create|drop)\b/i.test(l));
    for (const line of statements) {
      expect(line).not.toMatch(/drop (table|column)/i);
      if (/^\s*alter table/i.test(line)) expect(line).toMatch(/whatsapp_flow_(definitions|sessions) enable row level security/);
    }
  });

  it("allows one published version per key and a unique, long flow_token", () => {
    expect(sql).toMatch(/unique index if not exists whatsapp_flow_definitions_one_published[\s\S]*?where status = 'published'/);
    expect(sql).toContain("constraint whatsapp_flow_sessions_token_key unique (flow_token)");
    expect(sql).toContain("check (char_length(flow_token) between 32 and 256)");
    expect(sql).toContain("check (meta_flow_id ~ '^[0-9]{5,32}$')");
  });

  it("enables RLS on both tables: admins read, no client writes", () => {
    for (const table of ["whatsapp_flow_definitions", "whatsapp_flow_sessions"]) {
      expect(sql).toContain(`alter table public.${table} enable row level security`);
      expect(sql).toContain(`revoke all on table public.${table} from anon`);
      expect(sql).toContain(`revoke insert, update, delete, truncate on table public.${table} from authenticated`);
    }
    expect(sql.match(/for select using \(public\.is_admin_role\(\)\)/g)).toHaveLength(2);
    expect(sql).not.toMatch(/create policy[^;]*for (all|insert|update|delete)/i);
  });

  it("stores no phone number or document column on sessions", () => {
    const sessions = sql.slice(sql.indexOf("create table if not exists public.whatsapp_flow_sessions"));
    const body = sessions.slice(0, sessions.indexOf(");"));
    expect(body).not.toMatch(/phone|wa_id|mobile|document|file/i);
  });
});
