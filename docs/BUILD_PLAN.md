# Build Plan

The order in which v1.0 gets built, as vertical slices. Each slice ends in something that runs and
can be checked. Its "Done when" check must pass before the next slice starts.

- **What** each ID means is in `docs/REQUIREMENTS.md` (the SRS). **How** to build it is in
  `docs/DESIGN.md`. This file only says **when**. If it disagrees with either doc, the doc wins:
  flag it and fix it with `/spec-change`.
- Scope is still gated by SRS §11. A slice never switches on work tagged for a later release.
- One slice, or one part of a slice, per branch (`feat/<short-name>`). Cite the slice in the PR.
- When a slice is finished, mark it **Done** in the status table and add a CHANGELOG entry.

## Status

| Slice | Name | Status |
|---|---|---|
| 0 | Rails | **Done** |
| 1 | Core primitives | **Done** |
| 2 | Persistence | **Done** |
| 3 | Schedule engine | **Done** |
| 4 | Shell, design system, Today (read-only) | **Done** |
| 5 | Start a plan from a template | **Done** |
| 6 | Log a session | **Done** |
| ✓ | Checkpoint: gym test (runs alongside 7–9) | In progress: simulated round done, real gym to do |
| 7 | PRs and history | **Done** |
| 8 | Double progression | **Done** |
| 9 | Week and progress | **Done** |
| 10 | Missed workouts and schedule changes | **Done** |
| 11 | Cycle Review and Final Review | **Done** |
| 12 | Plan builder | **Done** |
| 13 | Skill Library | **Done** |
| 14 | Settings and data safety | **Done** |
| 15 | Release hardening and v1.0 | In progress: code done, release steps to do |

---

## Before and alongside the slices

These aren't code, but they have long lead times, so they run in parallel from the start.

- Apple and Google developer accounts.
- The privacy policy page (NFR-13), needed for both store listings.
- **Recruit 12+ Android testers now.** Play requires a closed test before production (NFR-15), and
  Slice 15 can't finish until it has run its full period.
- Give OQ-1 (template exercise lists) and the `explanations.json` copy review an owner and a date.
  Slice 5 seeds placeholders; Slice 15 can't ship with them.

---

## Foundations

### Slice 0 — Rails

Expo + TypeScript strict, ESLint with the `src/core` / `src/data` / `src/services` import
boundaries, Prettier, Jest with the `better-sqlite3` adapter, GitHub Actions (tsc → lint → test →
licence check → AC-coverage script), `src/config/release.ts` flags, MIT licence, README, CHANGELOG,
`THIRD_PARTY_NOTICES.md`, both docs at `docs/`.

- **IDs:** NFR-10, NFR-13, NFR-14, SRS §1.3, D-18.
- **Done when:** a blank app boots on iOS and Android, CI is green, and boundary violations fail lint.

### Slice 1 — Core primitives

`units.ts`, `rounding.ts`, `dates.ts`, `loads.ts`, `e1rm.ts`. Table-driven tests under all three CI
time zones, including the month, leap-year and DST cases in DESIGN §9.4.

- **IDs:** FR-12.1, FR-1.6, FR-3.2, FR-3.5 (formula), FR-3.6, FR-3.12. AC-8, AC-10 (maths), AC-54,
  AC-61–63 (maths).
- **Done when:** 100% line and branch coverage in these files, and a kg↔lb rounding test proves
  176.4 lb displays as 175 lb.

### Slice 2 — Persistence

The full DESIGN §4 schema for all releases, Drizzle migrations, repositories, the seeded Skill
Library, the settings singleton, the storage location and the OS backup config.

- **IDs:** FR-1.1, FR-1.2, FR-1.8, NFR-2, NFR-4, DESIGN §2.7.
- **Done when:** migrations run on device and in tests, and the repository and constraint tests pass.

### Slice 3 — Schedule engine

Generation from phase blueprints, week/cycle/cycle-group indexing, partial cycles, continuations,
deload generation, derived missed status and progress.

- **IDs:** FR-2.5, FR-2.11, FR-2.12 (generation), FR-2.15 (slots), FR-4.2, FR-4.3, FR-4.9,
  FR-4.11, FR-8.3. D-1, D-14, D-20, C-1. AC-2, AC-57, AC-70 (added by D-30).
- **Done when:** a 13-week beginner plan generates the week-7 deload and a Block 2 continuation
  numbered cycles 4–6, entirely in service tests with no UI (`src/services/startPlan.test.ts`).

---

## Core loop

### Slice 4 — Shell, design system, Today (read-only)

**Starts with the `useLiveQuery` spike** carried over from Slice 0 (see `docs/SETUP.md`): Today
reads live data, so confirm it works with the Drizzle Expo driver before building on it.

Tokens, typography, the DESIGN §6.5 components, tab navigation, the first-launch disclaimer,
`content/explanations.json` and the ⓘ component. Then Today, plus its empty state when there is
no plan. On a device, Today's empty state offers **Load sample plan (dev)** in development mode
only (`__DEV__`, which includes Expo Go): a `src/services/dev` service builds the Beginner Strength shape (app code can't import
`test/fixtures`, and production bundles drop the service). This is where the visual direction
gets validated, before there are twelve screens to redo.

- **IDs:** FR-5, FR-6.1, FR-6.3, FR-7.1–7.5, FR-7.7, FR-7.8, NFR-7 checklist, contrast tests. AC-71
  (added by D-36).
- **Done when:** on a phone, a fresh install shows the disclaimer; after "I understand", Today
  shows the empty state; "Load sample plan (dev)" then shows this week's workout with loads, the
  ribbon, the progress meter and the week strip, in light and dark and at 200% text.

### Slice 5 — Start a plan from a template

The onboarding stack after the disclaimer (units, the "your data" note, and Get started: pick a
template, build a plan or skip; DESIGN §7.15 steps 3–5 and §7.1 launch rule 3), the Plans tab,
template detail, plan setup (start date, weekdays, 1RMs), the "Estimate it for me" flow, and the
two beginner template seeds.

- **IDs:** FR-2.1–2.3, FR-3.3, FR-3.3a, FR-3.3b, FR-4.1, FR-4.4, DESIGN §7.15. AC-1.
- **Blocked by OQ-1** for the final exercise lists. Seed with `TODO(OQ-1)` placeholders and keep the
  release-branch check that fails on them.
- **Done when:** install → disclaimer → pick Beginner Strength → Today shows Monday's workout.

### Slice 6 — Log a session

**Starts with the Android rest-timer notification spike** carried over from Slice 0: time a
background notification on a real Android phone (DESIGN §2.6). If it fires late, the in-app
countdown stays authoritative.

**Deferred (D-43):** the spike wasn't run before the slice closed, because no Android phone was to hand.
The measuring tool is built (More tab, development builds only). Run it at the gym-test checkpoint
or, at the latest, as the rest-timer item in `docs/RELEASE_CHECKLIST.md`, and record the result in
`docs/SETUP.md`.

The full logging flow: pre-filled sets, one-tap "done as planned", the inline RPE picker with RPE
required on main lifts and top sets, top-set display, warm-ups, failed sets, add/remove/swap (needs
a minimal skill picker), the rest timer with a background notification, keep-awake, crash
recovery, ad-hoc sessions, and the session summary with total volume.

- **IDs:** FR-9 except FR-9.12, FR-1.8 volume multiplier, FR-2.4 top-set prescription as consumed
  by sessions, FR-6.2 RPE tip. AC-3, AC-7, AC-31, AC-37, AC-38, AC-39, AC-40 (logging; its PR is
  Slice 7), AC-43 (the RPE tip), AC-44 (PRs from Slice 7), AC-55.
- FR-9.12 (edit or delete a past session) is built in Slice 7, with the PR replay it needs (AC-5).
- The single highest-value slice. After it, the app replaces the Notion setup for one workout at a
  time.

### Checkpoint — Gym test

Train with the app for 1–2 weeks as soon as Slice 6 is on a phone. Slices 7–9 carry on meanwhile.

- **Done when:** findings are logged, and DESIGN §6 and §7 are updated through `/spec-change`
  before Slice 10 starts. Screens built after this point follow the updated design.
- **Findings:** `docs/GYM_TEST.md`. Round 1 was simulated, with three personas on the real
  screens (`test/app/gymsim/`); its design changes are D-45. Round 2, training with the app on a
  phone, is still to do, together with the Android notification spike (D-43).

### Slice 7 — PRs and history

Automatic detection on finish, the summary and Today highlights, the PR board, recalculation on
edit or delete, the session list and session detail.

- **IDs:** FR-9.12, FR-10.1–10.3, FR-10.5, FR-10.7, FR-11.1, FR-11.3. C-7. AC-4, AC-5, AC-23 (a
  PR never changes the 1RM or TM by itself).

### Slice 8 — Double progression

Working-load carry-forward, rep pre-fill, the increase badge and one-tap revert, "last time" data,
the neutral reduce hint, and pausing during deloads.

- **IDs:** FR-3.15, FR-9.5, FR-2.15 (progression follows the workout). D-9, D-12, D-13, D-20,
  C-10. AC-28, AC-29, AC-56, AC-64.
- AC-64's second half (editing a workout changes every open appearance) is tested here at service
  level. The builder UI for it comes in Slice 12.
- **Built:** AC-28, AC-29, AC-56 and AC-64 have tests; the details the docs left open are D-44.

### Slice 9 — Week and progress

The calendar-week view with statuses, week stepping, the plan progress meter and adherence, and the
full plan overview grid.

- **IDs:** FR-8.1–8.4. D-7. AC-51.
- **Built:** AC-51 has tests (the calendar week in core and the Week view-model, and the start-date
  default in plan setup). Workout detail starts only today's workout; Start on a missed one, Move,
  Skip and the shifts come with Slice 10's FR-7.6 options.

---

## Keeping a plan alive

### Slice 10 — Missed workouts and schedule changes

The three missed-workout options, shift with both-direction validation, single move with the
same-day warning, skip, schedule history, undo, the plan auto-completion check, reminder
rescheduling, and the `reconcile` service.

- **IDs:** FR-4.5, FR-4.6, FR-4.7, FR-4.12–4.14, FR-7.6, FR-12.5. D-3, D-4, C-3, C-14. AC-6, AC-11,
  AC-12, AC-15, AC-19, AC-47, AC-48.
- Earlier than the builder, because a missed session happens on day two. A plan built from scratch
  can wait.
- **Built:** AC-6, AC-11, AC-12, AC-15, AC-19, AC-47 and AC-48 have tests, from the core rules
  through the services to the screens. `reconcile` runs at launch, on return to the app and at
  midnight; its review steps (D-21) come with Slice 11. The details the docs left open are D-46.
- **Decided while building:**
  - The schedule history, with Undo, sits on the plan overview until Plan Detail (Slice 12).
  - When the plan's last day has passed with workouts missed, Today says so and offers Push rest
    back. Finish plan comes with the Final Review (Slice 11). A plan whose workouts are all done
    or skipped completes by itself.
  - The workout-day reminder is built but stays off until Settings adds its switch (Slice 14).
  - The missed card's buttons act on the oldest missed workout; the others are listed under it
    and open Workout detail.

### Slice 11 — Cycle Review and Final Review

Review creation on cycle resolution, the pending banner and oldest-first ordering, suggestion maths
for all four rules including the top-set qualifying rule, accept/edit/keep/lower, the cycle lock,
late completion, the Final Review replacing the last cycle review, Program Summary, manual 1RM
updates between plans, and ending a plan early (with the "Review now / End without reviewing"
choice when a review is pending).

- **IDs:** FR-3.1, FR-3.4, FR-3.5, FR-3.7–3.11, FR-3.14, FR-4.15, FR-6.2 review tip. D-5, D-6, D-24,
  C-8, C-9, C-13. AC-14/14b/14c, AC-16, AC-17, AC-20, AC-24–27, AC-49, AC-50, AC-61–63, AC-65,
  AC-66, AC-68.
- Ending a plan early sits here rather than in Slice 10 because it has to handle pending reviews.
- **Done when:** a 2-week cycle finishes, the review opens, and "Increase all" moves cycle 3's loads
  and writes one history row.
- **Built:** AC-14, AC-14b, AC-14c, AC-16, AC-17, AC-20, AC-24–27, AC-49, AC-50, AC-61–63, AC-65,
  AC-66, AC-68 and AC-72 have tests, from the core rules through the services to the screens. The
  "Done when" check also runs through the real screens in the gym sim (`sam.test.tsx`: cycle 2's
  last workout, Done, the review, "Increase all", then cycle 3's squat at 140 lb, up from 135).
- **Decided while building** (recorded as D-47, with SRS 1.7):
  - The Final Review's "N of M sessions" counts the whole program.
  - Ending a plan, or starting another, is refused while one of its workouts is in progress.
  - The primary button reads "Increase all" while every item is at its default; once an item is
    kept or edited it reads "Confirm 1RMs" and confirms what is shown.
  - The 1RM section and End plan sit on the plan overview until Plan Detail (Slice 12). Editing a
    running plan's 1RMs before its first workout (FR-3.3b) comes with Plan Detail.
  - Finish plan, and the session summary's Done after a cycle's last workout, open the oldest
    pending review (D-6).
  - Today's banner shows the running plan's reviews only. A finished plan's waiting Final Review
    shows while no plan runs; once another plan starts it stays pending but hidden.
  - The End plan sheet says "Workouts from today on will be marked as not done": §7.9 says
    "after today", but today's open workout becomes not done too (§3.7).
  - A fixed rule given in one unit only applies in both (C-8).
  - A percentage or fixed suggestion that rounds back to the current 1RM suggests one increment
    more (FR-3.5, AC-72), so a light lift on a small percentage still progresses.

---

## Completing v1.0

### Slice 12 — Plan builder

A single scrolling builder for one training phase: phase settings, cycle weeks with weekday pins,
the workout and set editor with all five load types including top sets, copy week, reorder and
supersets, adding skills from the library, inserting a deload inside a phase (draft plans only,
D-23), blueprint edits after start, and Plan Detail without
the load table.

- **IDs:** FR-1.7, FR-2.4, FR-2.6, FR-2.7, FR-2.9, FR-2.12 (insertion), FR-2.15 (editing). D-23,
  C-5. AC-30, AC-53.
- **Built:** AC-30 and AC-53 have service tests, and the builder's rules (`src/core/builder.ts`) and
  after-start slot edits (`src/core/schedule/edits.ts`) have full coverage. The gym sim builds a
  plan through the real screens (`test/app/builder.test.tsx`): Lower (squat 4 × 5 @ 80% after a
  top set, then curls) and Upper (bench), a schedule copied to Week B, a deload after week 6, then
  setup, start, a 1RM change on Plan Detail, and a Saturday added after the start.
- **Decided while building** (recorded as D-48, with SRS 1.8):
  - A new plan gets the estimated rule with a +2.5% fallback; each %-based lift's rule can differ
    from the phase's ("Same as phase").
  - The deload sheet edits length, sets %, load % and RPE cap. A new sets % or RPE cap rebuilds
    the deload's workouts after a warning; load % applies directly.
  - "Remove deload" in a draft joins the weeks either side of it back into one phase (FR-2.12).
  - After start, switching a day's workout switches its workouts still to do from today.
  - Any plan can be deleted, keeping its history and PRs, except while one of its workouts is in
    progress (new FR-4.16). Plan Detail offers it, and so does a draft's builder.
  - Plan setup has "Edit plan"; the builder's Save returns there. Drafts in My plans open the
    builder.
  - Phase length, cycle length, deload settings and weekdays change only in a draft. Rules and
    TM % lock at the first logged workout.
  - A workout taken off its last day, but used by done or missed workouts, is kept and listed as
    "Not on any day" so it can go back on a day.
  - The skill picker's filters come with Slice 13.

### Slice 13 — Skill Library

Custom skill create/edit/archive, search and filters, per-unit increments, and the FR-1.10
snapshots and field locks surfaced in the editor.

- **IDs:** FR-1.3–1.6, FR-1.9, FR-1.10. D-16. AC-60.
- **Built:** AC-60 has tests from the core rules (`src/core/skills.ts`, full coverage) through the
  services to the screens. The gym sim (`test/app/library.test.tsx`) creates a custom exercise,
  finds it by a secondary muscle, logs it outside a plan, then edits it: tracking type and load
  convention are locked with the reason, the rest changes, and the logged workout still shows
  40 kg × 8 with its volume counted one side.
- **Decided while building** (recorded as D-49, with SRS 1.9):
  - Built-in exercises change only their increments, and can be archived.
  - A custom exercise's tracking type and load convention also lock while a draft or running plan
    uses it; the editor names the plan.
  - The muscle filter matches primary or secondary muscles.
  - Names are unique, ignoring case and spaces, archived ones included.
  - The Skill picker has the same filters, and a swap starts filtered to the swapped exercise's
    muscle.
  - New term explanations for main lift, per side, unilateral and load increment.

### Slice 14 — Settings and data safety

Units, rest default, week start, increments, notifications, theme, JSON export and import with
validation and a pre-import backup, backup status and the 30-day reminder, the tips toggle,
About → Disclaimer, and the "Export raw database" option on the launch failure screen.

- **IDs:** FR-12.1–12.8, FR-5.3, FR-6.2, NFR-4 import rules, DESIGN §4.6 (raw export). AC-41,
  AC-42, AC-45 (the backup reminder on Today), AC-69.
- **Built:** AC-41 and AC-69 run on Beginner Strength after two weeks of logged training
  (`src/services/backup.test.ts`): a full round trip, an older file, a newer one, and damaged files
  that leave the current data as it was. AC-42 is in `src/services/timeZones.test.ts`. AC-45 and
  every setting run through the real screens (`test/app/settings.test.tsx`).
- **Decided while building** (recorded as D-50, with SRS 1.10): where the pre-import backup goes,
  changes to built-in exercises travel in the file, and the reminder counts from onboarding.
- **Also here:** the first deload's tip (FR-6.2), which had copy but was never shown.
- **Still to check on a phone:** the share sheet, file picker, notification permission and raw
  database export. Tests use fakes for these.

### Slice 15 — Release hardening and v1.0

An accessibility pass, the cold-start budget, an airplane-mode run-through, a device backup restore
test, OQ-1 resolved with the seeds finalised and every `TODO(OQ-1)` removed, the product owner's
review of the `content/explanations.json` copy (§7.16), and the device
checklist (`docs/RELEASE_CHECKLIST.md`). Then TestFlight and the Play closed test, followed by the
release: store listings ("Data Not Collected") and privacy labels, screenshots, README and
CHANGELOG. Run `/release-check 1.0` before each store build.

- **IDs:** NFR-5, NFR-7, NFR-13, NFR-15. AC-9.
- **Built:**
  - AC-9 runs first launch, plan setup, a workout, a review and a backup round trip through the real
    screens with every network API failing (`test/app/release.test.tsx`). `test/offline.test.ts`
    checks that `src` and `app` have no network code (NFR-11).
  - An accessibility check visits every screen: each control has a role, a name and a 48 dp target.
  - "Estimate it for me" saves its test set as a finished "1RM estimate" session that belongs to no
    plan and counts for PRs (FR-3.3a step 5). Slice 6 had left this out.
  - The privacy policy is written (`docs/PRIVACY.md`) and needs hosting.
- **To do before a store build:**
  - OQ-1: choose the template exercises, then remove every `TODO(OQ-1)`.
  - Review `content/explanations.json` (§7.16).
  - Choose the iOS bundle identifier and Android package name, and set up EAS. `app.json` has neither.
  - Replace the Expo template's icon and splash screen.
  - Bundle the full licence texts: the app lists each licence by name only.
  - Work through `docs/RELEASE_CHECKLIST.md` on an iPhone and an Android phone, including the cold
    start budget and the deferred rest-timer timing test (D-43).
  - Host the privacy policy, take the README and store screenshots, and write the store listings.
  - TestFlight and the Play closed test, with 12+ testers.
- **Done when:** the closed test has run its full period with no open P1 bugs, and v1.0.0 is live in
  both stores.

---

## After v1.0

- Run the OQ-2 cloud-backup spike before any FR-12.9 work.
- v1.1 scope is in SRS §11. Plan its slices here once v1.0 ships.
