# Admin panel / CRM — redesign plan

**Plan only. No code, no migration, no deployment.** Every number below was measured
against this repository and the production database on 4 December 2026, read-only.

---

## 1. What I measured, before forming an opinion

| | |
|---|---:|
| Admin pages (`src/app/admin/**/page.tsx`) | **97** |
| Top-level admin sections | **59** |
| Sidebar items, customer workspace | **51** in **11** groups |
| Sidebar items, partner workspace | **11** in **4** groups |
| Raw Tailwind palette classes in admin | **4,335** |
| Design-system (`ds-`) classes in admin | **411** |
| Distinct colour values in admin | **111** |
| Distinct colour *families* in admin | **16** |
| Hardcoded hex literals in admin | **86** |
| Corner-radius variants in use | **7** |
| Shadow variants in use | **7** |
| `dark:` classes in admin | **0** |
| Admin components that are client components | **81 of 88** |
| Supabase queries per dashboard load | **36** |
| Largest admin component | **1,845 lines** |

The 16 colour families: `amber blue cyan emerald gray green indigo orange pink purple
red rose sky slate teal violet`.

---

## 2. The diagnosis — three problems, not thirty

### 2.1 There is a design system, and the admin panel does not use it

**91% of the admin's colour is hand-picked** — 4,335 raw palette classes against 411
design-system ones. `globals.css` defines 168 custom properties and the admin ignores
almost all of them.

The proof that nothing is central: `#1268e8` and `#1268E8` both appear as literals.
That is one colour, spelled two ways, because there is no one place that owns it.

This is the whole answer to "colours bahut bekar hain". It is not that a bad palette was
chosen. **No palette was ever chosen.** 111 values accumulated one screen at a time, and
16 colour families now compete on the same page — the orange icons fight the blue
primary, which fights the navy logout block.

Same story for shape: **7 corner radii** (382 × `rounded-xl`, 246 × `rounded-2xl`,
147 × `rounded-lg`, 47 × `rounded-md`, 32 × `rounded-3xl` …) and **7 shadow variants**.
Only 60 uses of `rounded-ds` and 11 of `shadow-ds-sm` — the tokens exist and lost.

**Why it reads as "bulky and confusing" rather than just "wrong colour":** with 16
families in play, nothing can be emphasis. When every card is a different grey and every
chip a different hue, the eye has no ranking to follow, so every element shouts equally.
That is the actual mechanism behind the feeling.

### 2.2 Navigation hides the product from the person using it

97 pages are reached through **a two-mode switcher plus a 51-item sidebar**.

- The workspace switcher (`Customer` / `Partners & Staff`) means **half the product is
  always invisible.** There is a `workspaceForPath()` function whose job is to guess
  which half you are in — that function existing is the smell.
- 51 items in 11 groups is past what anyone scans. The groups run `Overview, WhatsApp,
  Customers, Leads & Sales, Work in progress, Services, Website, Money, Messages,
  Reports & Automation, Settings`. "Website" alone has 11 items.
- You could not find the one button you needed earlier today. That was not carelessness
  — it was on a different page from the one the label suggested, under a Hindi label
  ("Number wale login par laayein") that does not match the English section it sits in.
  **With 97 pages, finding beats browsing, and there is no search.**
- The **Logout** button is the largest, darkest, highest-contrast element on the entire
  screen. It is the least-used action in the product given the most visual weight. In the
  first screenshot it is also the only thing left on screen after scrolling — the sidebar
  nav scrolls away and logout stays.

### 2.3 The dashboard is not telling the truth

This is the most serious finding, and it is why the panel feels untrustworthy before it
feels ugly.

**Two widgets are broken, and both report their failure as "no data".**

I traced the root cause. `src/lib/admin/dashboard-data.ts` lines 394 and 399 select
`customer_name` from `applications`:

```
.select("id, service_name, customer_name, customer_details, form_data, status, …")
```

**`applications.customer_name` does not exist in production.** I checked
`information_schema`: every other column in that select is real; that one is `MISSING`.
PostgREST rejects the whole query, the code falls back to an empty array, and the UI
renders *"No applications in this period."*

Production actually holds **237 applications, 18 of them in the last 7 days.** The stat
card on the same screen says `Applications (period) 18` — correct, because it is a
separate counting query that does not touch the missing column. **So the same screen
shows 18 applications and "no applications", and blames the date range for it.**

The second widget is simpler. `Newest customers` renders five identical rows reading
"Customer record". Line 415 fetches `id, name, created_at` — the name is there — and
line 679 throws it away:

```
title: "Customer record",     // hardcoded; `c.name` is fetched and discarded
```

There are **6 customers in production and all 6 have names.**

Other reconciliation problems visible in the screenshots, worth a pass but less certain:
`196 Applications with nobody on them` vs `Pending Applications 189`; `+260%` printed
twice; `0%` shown under zeros where no comparison is meaningful.

`customer_name` is referenced in **66 files**. Not all of those read it off
`applications` — some are other tables, some are local variables — but that sweep is
part of the fix, not an afterthought.

---

## 3. What "premium, professional, minimal" should mean here — as rules, not adjectives

A CRM is not a landing page. Premium here means **the screen answers a question in one
look and never makes you doubt it.** Four rules:

1. **One accent, four statuses, one neutral ramp.** Colour only earns its place when it
   means something. Everything else is neutral.
2. **Density is respect.** The dashboard currently spends roughly the first 400px on a
   display-size heading and a subtitle before showing a single number. A CRM owner opens
   this screen twenty times a day; the state should be visible without scrolling.
3. **One component per job.** One Card, one Table, one StatCard, one PageHeader — not 7
   radii worth of improvisation.
4. **A widget that cannot load says so.** Never "no data" for "query failed".

### The target system

| Layer | Today | Target |
|---|---:|---|
| Colour families | 16 | **3** — neutral, one accent, four semantic statuses |
| Colour values | 111 | **~22** |
| Hex literals | 86 | **0** |
| Corner radii | 7 | **2** — control, card |
| Shadows | 7 | **2** — resting, raised |
| Type sizes | ad hoc | **5** |
| Font weights | 4+ | **2** |

Orange becomes brand-only — the wordmark, nothing functional. Right now it sits on icons
and chips where it competes with the blue for "this is actionable", which is why neither
reads as primary.

**You already own the right module.** `src/lib/admin/status-tone.ts` is exactly this
idea, built correctly. It is used 411 times against 4,335 hand-written alternatives. The
work is not inventing a system — it is finishing the migration to the one that exists.

---

## 4. The plan — five phases, each shippable on its own

Ordered by trust-per-hour, not by how it looks on a slide. Nothing here is a rewrite.

### Phase 0 — Stop the dashboard lying *(half a day)*

- Fix the `applications.customer_name` select. Decide whether the column should exist or
  whether the code should read the name out of `customer_details`/`form_data`, then sweep
  the other reads across the 66 files.
- Show the customer's real name in `Newest customers`, or delete the widget. Five
  identical rows is worse than no widget.
- Make every dashboard widget distinguish **failed** from **empty**. An error gets a
  visible "could not load — retry", never a cheerful empty state.
- Reconcile `196` vs `189`; drop `0%` on zeros; stop printing `+260%` twice.

**Why first:** it is the cheapest work on this list and the only part that changes
whether you can believe the screen. Redesigning a dashboard that lies just makes a
prettier lie.

### Phase 1 — Make the system real, and make it stick *(1–2 days)*

- Define the ~22 values in one file. Map every one of the 111 current values onto them.
- **Add a lint rule that fails the build on a raw palette class or a hex literal under
  `src/app/admin` and `src/components/admin`.** Without this, phase 3 silently rots back
  — the same way `rounded-ds` lost to `rounded-xl`.
- Check every text/background pair for WCAG AA (4.5:1). This has caught real failures in
  this codebase before.

No visible change yet. This phase is the floor everything else stands on.

### Phase 2 — The shell *(2–3 days)*

One change, felt on all 97 pages.

- **Remove the workspace switcher.** One sidebar, groups collapsed by default, the
  current section open. Delete `workspaceForPath()` and its guessing.
- **Add `Cmd/Ctrl+K` command search** over all 97 pages, by label *and* by what the page
  does — so "password", "reset", "credentials" all find the button you could not find
  today. With 97 destinations this matters more than any amount of menu tidying.
- **Pin 6–8 items**, chosen from real usage, not from the org chart. Everything else
  lives in search and the collapsed groups.
- **Logout goes into a user menu** in the top bar. The sidebar's bottom returns to the
  content.
- Fix the scroll behaviour visible in the first screenshot — the nav scrolls, the panel
  ends mid-air, and the layout breaks.

### Phase 3 — The primitives, then the screens *(1–2 weeks, in batches)*

Build one each of: `Card`, `PageHeader`, `StatCard`, `DataTable`, `Toolbar`, `EmptyState`,
`ErrorState`. Then migrate screens **in batches, highest-traffic first** — Dashboard,
Applications, Customers, DC Partners, Payments — shipping each batch.

The three largest files (1,845 / 1,479 / 1,240 lines) get split as they are migrated, not
as a separate project.

### Phase 4 — Density and speed *(3–4 days)*

- Rebuild the dashboard: state visible without scrolling, chart only where a trend is
  actually readable (the current one plots six sparse points across a very wide box).
- Cut the **36 queries per dashboard load**. Many are `count(*)` that can be one grouped
  query or a cached rollup.
- Move admin components off the client where they do not need interactivity — **81 of 88
  are client components today**, and most are read-only tables.

### Phase 5 — Dark mode *(1 day, nearly free)*

`globals.css` already defines dark tokens. The admin has **zero** `dark:` classes. Once
phase 1 lands, dark mode is mostly a matter of letting the tokens do their job.

---

## 5. What I deliberately will not do

- **No rewrite.** 97 working pages get migrated behind a stable set of primitives. A
  parallel rebuild would mean months where neither version is finished.
- **No new nav taxonomy invented from the outside.** The grouping should follow how you
  actually work. That is a question for you, in §7.
- **No redesign before phase 0.** Fixing colours on a dashboard that reports 237
  applications as "none" is the wrong order.

---

## 6. Risks

| Risk | Handling |
|---|---|
| Token migration silently reverts | The phase 1 lint rule fails the build; that is its whole purpose |
| A colour swap breaks contrast somewhere | Measure every pair against AA before migrating, as was done for status tones |
| Removing the workspace switcher hides something | `nav.contract.test.ts` already asserts every route appears exactly once — extend it rather than replace it |
| 97-page migration stalls half-done | Batches ship independently; the lint rule stops new screens from being written the old way |
| `customer_name` fix touches 66 files | Sweep and test before changing; some are other tables and must not be touched |

---

## 7. Decisions I need from you

1. **Which 6–8 screens do you open every day?** This decides what gets pinned. I can
   guess from the code; I would rather not.
2. **Is the `Customer` / `Partners & Staff` split something you want**, or did it appear
   because the sidebar got too long? My read is the second, but it is your workflow.
3. **Should the dashboard show customer names?** Phase 0 can show the real name or drop
   the widget — the current state exists because someone started redacting and stopped
   halfway.
4. **Accent colour: keep the blue (`#1268e8`) or move to the orange?** Today both claim
   "primary" and neither wins. One has to.
5. **Dark mode — wanted, or not worth the row?** It is cheap after phase 1, but it is
   another surface to keep correct.

---

## 8. Honest sizing

Phases 0–2 are where almost all the felt improvement lives, and they are roughly **a
week**. Phase 3 is the long tail — real, but it can run in batches alongside other work
without blocking anything.

If only one thing gets done: **phase 0**, then the **lint rule from phase 1**. The first
makes the panel honest; the second stops it getting worse while the rest waits.
