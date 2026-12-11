import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const dir = join(process.cwd(), "supabase/migrations");
const queue = readFileSync(join(dir, "20261211091000_whatsapp_webhook_events.sql"), "utf8");
const reconcile = readFileSync(join(dir, "20261211090000_whatsapp_inbox_schema_reconcile.sql"), "utf8");

describe("whatsapp_webhook_events migration", () => {
  it("is additive and documents its rollback", () => {
    expect(queue).toContain("create table if not exists public.whatsapp_webhook_events");
    expect(queue).toMatch(/-- ROLLBACK:/);
    expect(queue).not.toMatch(/^\s*drop table(?! if exists public\.whatsapp_webhook_events)/im);
    expect(queue).not.toMatch(/alter table public\.whatsapp_(messages|conversations)/i);
  });

  it("enables RLS with admin read only and no client writes", () => {
    expect(queue).toContain("alter table public.whatsapp_webhook_events enable row level security");
    expect(queue).toMatch(/for select using \(public\.is_admin_role\(\)\)/);
    expect(queue).not.toMatch(/create policy[^;]*for (all|insert|update|delete)/i);
    expect(queue).toContain("revoke all on table public.whatsapp_webhook_events from anon");
  });

  it("keeps the claim RPC service_role only with an empty search_path", () => {
    expect(queue).toContain("set search_path = ''");
    expect(queue).toContain("for update skip locked");
    expect(queue).toMatch(/revoke all on function public\.claim_whatsapp_webhook_events\(integer, text, integer\) from anon, authenticated/);
    expect(queue).toMatch(/grant execute on function public\.claim_whatsapp_webhook_events\(integer, text, integer\) to service_role/);
  });

  it("dedupes on a sha256 of the raw body", () => {
    expect(queue).toContain("unique (payload_sha256)");
    expect(queue).toContain("'^[0-9a-f]{64}$'");
  });
});

describe("inbox schema reconcile migration", () => {
  it("only adds columns that production already has", () => {
    const statements = reconcile.split("\n").filter((l) => /^\s*(alter|create|drop)/i.test(l));
    for (const line of statements) {
      expect(line).toMatch(/^(alter table public\.whatsapp_conversations|create index if not exists)/);
    }
    expect(reconcile).toContain("add column if not exists last_message_preview text");
    expect(reconcile).toContain("add column if not exists lead_id uuid");
    expect(reconcile).toContain("add column if not exists tags text[]");
  });
});
