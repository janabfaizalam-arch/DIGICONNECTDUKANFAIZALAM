# DigiConnect Dukan — Claude ke liye short guide

Next.js (App Router) + Supabase + Tailwind. Code `src/` mein hai, DB migrations `supabase/` mein.

## Token bachane ke rules
- Pehle `Grep`/`Glob` se exact file dhoondo, phir sirf zaroori lines `offset/limit` se padho. Poori badi file mat padho.
- In cheezon ko mat padho jab tak user na bole: `*.lock`, `package-lock.json`, `pnpm-lock.yaml`, `public/` (images/videos),
  `build/`, `test-results/`, `.gradle/`, `.idea/`, `.codex-tmp/`, `node_modules/`, `.next/`, root ke `*_REPORT.md` / `*_AUDIT*.md`.
- Har kaam ke baad poora test suite mat chalao — sirf related test: `npx vitest run <file>`.
- Type check: `npm run type-check`. Lint: `npm run lint`. Full `npm run build` sirf release se pehle.
- Subagent / deep-research tabhi use karo jab user khud bole.
- Jawab chhote rakho; diff poora dobara chat mein mat chhapo.

## Structure
- `src/app` routes, `src/app/api` API routes, `src/components` UI, `src/lib` business logic (crm, communications, security, supabase).
- `supabase/migrations` SQL migrations. `scripts/` node helper scripts. `tests/` Playwright.
