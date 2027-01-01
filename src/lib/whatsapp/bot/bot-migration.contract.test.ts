import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

const sql = readFileSync(join(process.cwd(), "supabase/migrations/20261211052104_whatsapp_bot.sql"), "utf8");

describe("whatsapp bot migration", () => {
  it("is additive with a documented rollback", () => {
    expect(sql).toMatch(/-- ROLLBACK:/);
    const statements = sql.split("\n").filter((l) => /^\s*(alter|create|drop)\b/i.test(l));
    for (const line of statements) {
      expect(line).not.toMatch(/drop (table|column)/i);
    }
    expect(sql).not.toMatch(/alter table public\.whatsapp_messages/i);
    for (const col of ["bot_state", "bot_paused_until", "handover_reason", "handover_at", "bot_context"]) {
      expect(sql).toContain(`add column if not exists ${col}`);
    }
  });

  it("defaults every existing conversation to the bot's normal state", () => {
    expect(sql).toContain("add column if not exists bot_state text not null default 'active'");
    expect(sql).toContain("check (bot_state in ('active', 'handed_over', 'paused'))");
  });

  it("makes one interaction per inbound wamid", () => {
    expect(sql).toContain("constraint whatsapp_bot_interactions_inbound_key unique (inbound_meta_message_id)");
  });

  it("enables RLS: admins read, no client writes", () => {
    expect(sql).toContain("alter table public.whatsapp_bot_interactions enable row level security");
    expect(sql).toMatch(/for select using \(public\.is_admin_role\(\)\)/);
    expect(sql).not.toMatch(/create policy[^;]*for (all|insert|update|delete)/i);
    expect(sql).toContain("revoke all on table public.whatsapp_bot_interactions from anon");
  });
});
