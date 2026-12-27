# Changelog

Notable changes to Workout Planner. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/); releases follow the plan in
SRS §11 (v1.0 Core Loop, v1.1 Periodisation, v1.2 Insight & Polish).

`/release-check <version>` requires an entry here before a store build.

## [Unreleased]

### Changed

- A UI pass over every screen, checked in light and dark, on a small phone and at 200% text:
  - Drawn icons replace typed symbols, and the tabs have icons.
  - Loads and reps show large numbers with small units, and a session shows each exercise's
    target ("5 × 5 @ RPE 7–8").
  - Plan setup, onboarding and the 1RM estimate keep Back beside Next and show how far along
    you are.
  - Sheets clear the notch, the home bar and the keyboard.
  - At large text sizes, set and week rows wrap; numbers no longer split across lines.
  - "Add warm-up set" fills in a lighter load, halfway to the working sets (AC-74).
  - After a cycle with fewer than half its sessions done, the review no longer says "Well done",
    and says its suggestions don't allow for the missed sessions (AC-73).
  - The beginner templates say the app suggests increases for you to confirm.
  - Today says when a plan hasn't started yet, and lists workouts done without a plan.
- "Estimate it for me" saves the test set in History as a "1RM estimate" workout, and it counts for
  PRs (FR-3.3a).
- The app is named "Workout Planner" on the home screen.
- Gym-test findings, round 1 (D-45, `docs/GYM_TEST.md`). Three simulated lifters used the app
  through a week each, and these changes followed:
  - The number keypad shows the pre-filled value selected, and the first key replaces it.
    Typing 3 over 5 reps had given 53.
  - A load typed on a set still to do fills the exercise's later sets still to do, so a new
    accessory's weight is typed once. Top sets, warm-ups and done sets keep theirs.
  - Session messages show above the rest bar, and screen readers announce them.
  - A session finished 2 hours or more after its last set ends at that set, and the summary
    says "Ended at 20:46, your last set".
  - On a rest day, Today's week matches the week shown under it.
  - Exercises with a top set and back-off sets show a line for each on Today, Workout detail
    and the template preview: "Top 1–3 · 97.5 kg", then "3 × 5 · 80 kg".
  - "Estimate it for me" offers "6+" reps and "Under 7" RPE, and says what to do instead.
  - Plan setup says a cautious 1RM guess is fine, and when it can still be changed.
  - "+ Add set" names its exercise for screen readers, and the exercise menu has View history.
- The plan overview shows only the full plan grid. The 1RMs, schedule history and End plan moved
  to Plan Detail.
- Two workouts on the same day are always listed in their cycle order (DESIGN §3.8), not in
  the order their records were made.

### Fixed

- Onboarding's "Pick a plan" and "Build a plan" open what they name; both had left you on Today.
- Swiping back from Today after starting a plan no longer returns to its template or setup.
- "Build a plan" on an empty Today opens the builder.

### Added

- Settings (build plan Slice 14, FR-12.1–12.6, FR-5.3, FR-6.2, D-50), under More: units and default
  load increments, default rest, week start, keeping the screen on, a workout-day reminder at a
  time you pick, rest alerts, a light or dark theme, tips, and About with the disclaimer and
  open-source notices.
- Backups (FR-12.7, FR-12.8, NFR-4, AC-41, AC-45, AC-69, D-50): export everything to a file, and
  import it again on any phone. An import shows what the file holds and asks first, and keeps a
  copy of the data it replaces. A file that is damaged or from a newer version changes nothing.
  Today reminds you to back up after 30 days without an export.
- "Export raw database" on the screen shown when the data can't be opened (DESIGN §4.6).
- A privacy policy, `docs/PRIVACY.md` (NFR-13).
- The first deload week explains itself with a one-time tip on Today (FR-6.2).
- The Skill Library (build plan Slice 13, FR-1.3–1.6, FR-1.9, FR-1.10, AC-60, D-49), under More:
  search every exercise, filter by muscle (main or secondary) and equipment, and show archived
  ones. Create your own exercises with their muscles, equipment, tracking, load convention,
  unilateral and main-lift flags, and load increments. Built-in exercises can change their
  increments or be archived. Once an exercise is logged, or while a plan uses it, its tracking
  and load convention are locked, and the editor says why; past workouts keep how they were
  logged.
- The exercise picker has the same search and filters. Swapping an exercise starts with others
  for the same muscle.
- The plan builder (build plan Slice 12, FR-1.7, FR-2.4, FR-2.6, FR-2.7, FR-2.9, FR-2.12,
  FR-2.15, AC-30, AC-53, D-48): "Build a plan", in My plans or onboarding, opens a new plan with
  one 12-week phase. Add workouts, pick exercises from the library, set each set's load type
  (% of TM, top set, double progression, fixed or bodyweight), reps, RPE and rest, reorder
  exercises and make supersets. Put workouts on days for each cycle week, copy a week, and
  duplicate a workout to make a variant. Insert a deload after any week, or remove one, while the
  plan is a draft. Each lift's suggested increase can follow the phase or have its own rule.
- A running plan's workouts and days can still be edited: changes apply from today on, and done,
  skipped and missed workouts stay as they were (FR-2.9, C-5).
- Plan Detail, opened from the plan ribbon on Today or the plan card in My plans: phases, 1RMs and
  training maxes, Push back and Pull forward, the schedule history with Undo, End plan and Delete
  plan. Deleting a plan keeps its history and PRs (FR-4.16). Before the first workout, 1RMs can
  be changed here (FR-3.3b).
- Cycle Reviews and the Final Review (build plan Slice 11, FR-3.1, FR-3.4, FR-3.5, FR-3.7–3.11,
  FR-3.14, FR-4.15, FR-6.2, AC-14, AC-14b, AC-14c, AC-16, AC-17, AC-20, AC-24–27, AC-49, AC-50,
  AC-61–63, AC-65, AC-66, AC-68): when a cycle's workouts are all done, skipped or missed, a
  review suggests each lift's new 1RM, from a top set ("From 100 kg × 3 @ RPE 8") or the
  phase's rule ("+5 kg rule"), with the new training max. Accept, keep or set each value; a
  lower one is confirmed first. "Increase all" applies the suggestions from the next cycle.
- A finished cycle's last workout leads straight into its review. "Later" leaves it waiting, and
  Today shows a banner until it's done. Reviews are done oldest first, and each one is
  recalculated when it opens.
- The Final Review replaces the last cycle's review, and the Program Summary follows it: sessions,
  adherence, the PRs set during the plan, and each lift's 1RM from start to end. "Start a new
  plan" pre-fills those 1RMs.
- End plan, on the plan overview, offers any waiting review first ("Review now" or "End without
  reviewing"). Workouts from that day on show as not done and don't count against adherence.
  Starting a new plan while one runs now ends it, after the same choice.
- The plan overview shows each lift's 1RM and training max, with a note while they're locked
  for the cycle.
- A percentage or fixed rule too small to reach the next weight now suggests one increment more
  (FR-3.5, AC-72): a 40 kg press on +2.5% suggests 42.5 kg rather than 40.
- Between plans, an exercise's detail offers Update 1RM, with an optional note. A lower value is
  confirmed first, and the next plan starts from it.

- Missed workouts and schedule changes (build plan Slice 10, FR-4.5–4.7, FR-4.12–4.14, FR-7.6,
  FR-12.5, AC-6, AC-11, AC-12, AC-15, AC-19, AC-47, AC-48): Today shows missed workouts above
  the day's card, oldest first, with Do now and push the rest back, Move this one only, and Skip.
- Push back and pull forward, from Workout detail or Today's ⋯ menu, with a preview of every date
  that changes and the new end date. A shift is refused, with the reason, if it would put two
  workouts on one day or move one to before today or before the last finished workout.
- Move one workout to another day, with a warning when that day already has one (D-4).
- Schedule history on the plan overview (Week → View whole plan), with Undo for the latest change
  while none of the workouts it moved has been done or skipped since (C-3).
- When the plan's last day has passed with workouts missed, Today says so and offers Push rest
  back. A plan whose workouts are all done or skipped completes by itself.
- The plan is brought up to date at launch, on return to the app and at midnight. The
  workout-day reminder is rescheduled each time and after every change, but stays off until
  Settings adds its switch.

- Week and progress (build plan Slice 9, FR-8.1–8.4, D-7, AC-51): the Week tab shows the
  calendar week from the week-start setting, each day's workouts with their status (two on a
  day both show), and the plan week(s) in view, e.g. "Plan weeks 1–2" when a plan starts
  midweek. ‹ › or a swipe changes week, and tapping the dates comes back to this one.
- Workout detail: tapping a workout on the Week tab or the plan overview shows its exercises and
  loads, with Start for today's workout, Resume for one under way and View session for a finished
  one.
- The plan overview (Week → View whole plan): a row per plan week with its phase colour, deload
  and taper weeks labelled, a cell per workout with its status, and the full progress meter.

- Double progression (build plan Slice 8, FR-3.15, FR-9.5, FR-2.15, AC-28, AC-29, AC-56, AC-64):
  when every working set of an accessory reaches the top of its range at or below the target
  RPE, the next session pre-fills the load plus the skill's increment at the bottom of the range,
  with a "↑ +1 kg" badge and Revert increase in the exercise menu. Otherwise the most-lifted load
  carries forward and reps pre-fill from last time. Every appearance of a workout shares one
  track, deloads read it without changing it, and editing or deleting a past session replays it
  (D-44). After two sessions below the range on every set, a neutral "consider reducing the
  load" hint appears; loads never drop on their own.
- "Last: 3×8 @ 60 kg" under each exercise in a session (FR-9.5), and double-progression loads
  on Today, with "↑" when an increase is waiting.

- Personal records (build plan Slice 7, FR-10.1–10.3, FR-10.5, AC-4, AC-5, AC-23, AC-40, AC-54):
  finishing a workout records heaviest, estimated 1RM (RIR 0 when no RPE, D-10), reps at a
  weight, most reps, added load and longest time PRs. They show on the summary and on Today's
  completed card, and a skill's first log is named rather than celebrated (C-7). A PR never
  changes the 1RM or TM.
- History (FR-11.1, FR-11.3, FR-9.12): More → History lists finished workouts by month with ★ for
  PRs. Session detail shows every set, with Edit (the logging screen without a timer) and Delete.
  Both recalculate the PRs of the exercises they touch, and Delete puts a planned workout back
  into the plan (C-4).
- Progress is the PR board: every logged exercise with its headline record, searchable, opening
  an exercise detail with current PRs, 1RM history and recent workouts.
- A timing test for History and PR queries at 500 sessions × 40 sets (DESIGN §4.7).

- Log a session (build plan Slice 6, FR-9 except FR-9.12, AC-3, AC-7, AC-31, AC-37–40, AC-43,
  AC-44, AC-55): Start or Resume on Today opens the session screen with sets pre-filled (D-39), and
  ✓ logs a set as planned. Reps, load and time can be edited before or after.
- Per-set RPE (FR-9.2a): an inline 6–10 picker, pre-highlighted at the target RPE. It is required
  on main lifts and top sets, and can be dismissed on everything else. A one-time tip explains it
  (FR-6.2).
- Top sets (FR-9.2b) are labelled with their target ("Work up to 1–3 @ RPE 8"), and show the last
  top set as a reference.
- Warm-up and failed sets (FR-9.14, FR-9.15). Both are excluded from volume and set counts, and
  warm-ups need no RPE.
- For this session only (FR-9.4, D-40): add or remove sets, add a warm-up set, swap an exercise, or
  add an unplanned one from a skill picker. Done sets stay on the skill they were lifted on.
- A rest timer that starts after each set and can be skipped or adjusted. When it ends, a local
  notification fires even if the app is in the background (FR-9.6, DESIGN §2.6). There is also a
  stopwatch for timed sets.
- Notes on each exercise and on the session, and a session effort rating (FR-9.7). The screen stays
  awake while a session is open, if that setting is on.
- Finish with a summary of duration, total volume (unilateral skills count × 2, FR-1.8), sets
  completed, effort and note (FR-9.8, FR-9.9). A session can also be discarded after confirming
  (FR-9.11).
- A session left in progress reopens on the next launch (FR-9.10, §7.1 launch rule 4).
- Ad-hoc workouts from Today, outside any plan (FR-9.13). Only one session can be in progress at a
  time.
- Development only: a rest-timer notification timing tool on the More tab. It measures how late a
  notification fires on a locked Android phone (DESIGN §2.6).
- Build plan Slice 6 is done. The Android notification timing test is deferred to a later device
  test.

- Start a plan from a template (build plan Slice 5, FR-2.1–2.3, FR-3.3, FR-4.1, AC-1): the two
  beginner templates are seeded as Block 1 → Deload → Block 2 (D-37), the Plans tab and template
  detail browse them, and "Use this template" runs the three-step Plan setup — start date (D-38),
  training days and 1RMs — before generating the schedule.
- "Estimate it for me" (FR-3.3a): a four-step test-set flow whose confirmed value is written to
  1RM history as `setup_estimate`, with the §3.5 bounds and messages.
- Onboarding after the disclaimer (DESIGN §7.15, §7.1 launch rule 3): units, where the data lives,
  and what to do first.
- Build plan Slice 5 is done: walked through on a phone, from a fresh install through the
  disclaimer and onboarding to picking Beginner Strength and Today showing Monday's workout.
- Development only: "Reset app data" on the More tab clears everything the user made and puts the
  launch rules back, so the first-launch flow can be walked again without clearing Expo Go.

- The app runs in Expo Go: exclusive transactions open their own connection and switch foreign
  keys on before `BEGIN EXCLUSIVE`, instead of relying on a SQLite build flag Expo Go ignores
  (D-35).
- Today shows each exercise's target RPE on a second line ("@ RPE 7–8"), and a top set reads
  "Work up to 1–3 @ RPE 8" (FR-7.2, D-36, AC-71; SRS 1.5).
- Build plan Slice 4 is done: checked on an iPhone in Expo Go, from a fresh install through the
  disclaimer to Today with the sample plan, in light and dark and at 200% text.

- Specifications (`docs/REQUIREMENTS.md`, `docs/DESIGN.md`), CI, and the Claude Code configuration.
- Expo app scaffold (build plan Slice 0): Expo SDK 57, React Native 0.86, React 19,
  strict TypeScript, Expo Router, and the §2.2 folder layers.
- Two Jest projects — `core` (plain Node) and `app` (`jest-expo`) — with a 100% coverage threshold
  on `src/core`, and CI runs them under three time zones (NFR-12).
- ESLint layer boundaries (`import/no-restricted-paths`) and determinism rules that bar clock reads
  and randomness from `src/core` and `src/services`, with `src/services/clock.ts` exempt.
- Licence gate (`npm run check:licences`) over the production dependency tree; GPL and AGPL fail.
- Persistence (build plan Slice 2, NFR-2, NFR-4): the full DESIGN §4.3 schema for every release in
  Drizzle, versioned migrations applied in one exclusive transaction, and a test that compares the
  migrated database with the DDL in the doc. Repositories for settings, skills, templates, plans,
  blueprints and the schedule. A seeded Skill Library (FR-1.1), draft pending review.
- The database opens, migrates and seeds before any screen renders, and shows a blocking message
  if that fails. Android Auto Backup includes the database (DESIGN §2.7).

### Changed

- The build order is now `docs/BUILD_PLAN.md`: 16 vertical slices, each with its IDs, exit check
  and status. DESIGN §11 now points there (D-31).

- DESIGN 0.7: every TEXT primary key is `NOT NULL` (D-27); CHECKs require values explicitly, and
  local dates are format-checked (D-28). `docs/ERD.md` replaces the §4.2 sketch.
- Foreign keys are compiled on for every SQLite connection, so the app needs a development build
  rather than Expo Go.
- `Db` database interface (`src/data/db.ts`) with an Expo device driver and a `better-sqlite3` test
  driver, so data and service tests run in-memory against the same API (DESIGN §9.1).
- Core primitives (build plan Slice 1): `units`, `rounding`, `dates`, `loads` and
  `e1rm`, with 100% line and branch coverage and table-driven tests run under three time zones
  (FR-12.1, FR-1.6, FR-3.2, FR-3.5, FR-3.6, FR-3.12; AC-8, AC-10, AC-54, AC-61–63).
- Schedule engine (build plan Slice 3): schedule generation from phase blueprints with
  week, cycle and cycle-group numbering, partial cycles and continuations; derived missed status
  and progress; deload generation whose slots follow the training-day pins (D-30). The
  `startPlan` core steps and `insertDeload` services, tested in-memory with no UI (FR-2.5, FR-2.11,
  FR-2.12, FR-2.15, FR-4.2, FR-4.3, FR-4.9, FR-4.11, FR-8.3; AC-2, AC-57, AC-70).
- Live reads (D-32): `useLiveQuery` in `src/features` re-runs a repository read after every
  committed exclusive transaction, using a post-commit signal from `liveDb` in `src/data`. It
  replaces Drizzle's `useLiveQuery`, whose change events fire before commit.
- Design tokens (build plan Slice 4, DESIGN §6.2–6.4): light and dark colours, the Barlow type
  roles, spacing, radii and touch sizes, and the fonts loaded at launch. A contrast test checks
  every text colour on every surface in both themes (NFR-7). Adds `plateRedText` for red text,
  because plate red on set-row wells fell below WCAG AA (D-33).
- Today's components (build plan Slice 4, DESIGN §6.5): Button, BottomBar, StatusChip, LoadText,
  EmptyState, ExerciseCard, WeekStrip, ProgressMeter, PlanRibbon and Banner. Each has a spoken
  form for screen readers and 48 dp touch targets, and none caps text scaling (NFR-7, §7.17). If
  the fonts fail to load, text falls back to the system font.
- Status chips for in-progress and paused workouts, so every status the schedule engine derives
  can be shown (D-34).
- App shell (build plan Slice 4): the five tabs (DESIGN §7.1), the first-launch disclaimer with a
  single "I understand" that is stored with a timestamp and never shown again (FR-5.1–5.3), and
  the ⓘ term explanations read from `content/explanations.json` (FR-6.1, FR-6.3). The copy is
  a draft awaiting the product owner's review.
- Term sheets appear without sliding when the OS asks to reduce motion (DESIGN §6.4), and return
  screen-reader focus to the ⓘ when they close (§7.17).
- Today (build plan Slice 4, FR-7.1–7.5, FR-7.7, FR-7.8): today's workout with calculated loads
  and estimated duration, the rest-day card with the next workout, a done card, and the no-plan
  empty state, under the plan ribbon, progress meter and week strip. Loads use each cycle's 1RM
  (C-9). "Start workout" stays disabled until logging arrives in Slice 6. Development builds
  offer a sample plan from the empty state.
- Only the four font weights in use ship in the app bundle, not every weight of both families.
