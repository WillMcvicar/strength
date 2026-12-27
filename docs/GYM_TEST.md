# Gym-test log

The build plan's gym-test checkpoint (`docs/BUILD_PLAN.md`) asks for 1–2 weeks of training with
the app, with the findings fed back into DESIGN §6 and §7 before Slice 10. This file records each
round: what was tried, what was found, and what changed.

## Round 1: simulated (17 December 2026)

No phone could go to the gym, so three personas used the real screens instead. They ran on an
in-memory database with a fake clock and the launch rules of §7.1. Each one followed a realistic
week, read every screen as a text dump, and noted what got in the way.

- **Personas:** Sam (a beginner, in pounds), Will (intermediate, with top sets) and Priya (busy,
  often interrupted). See `test/app/gymsim/PERSONAS.md`.
- **Scenarios:** `test/app/gymsim/*.test.tsx`. They run with `npm test`, and assert each fix
  below, so a regression fails CI.
- **Walkthroughs:** `GYMSIM_OUT=<folder> npx jest test/app/gymsim` writes each persona's screens
  as Markdown.

### Fixed

Items 1–8 changed the design, through `/spec-change` (**D-45**, DESIGN 0.24, SRS 1.6). Items 9
and 10 were code that didn't yet match the design. Item 11 was built in Slice 10 (**D-46**),
and item 12 in Slice 13 (**D-49**).

| # | Finding | Who | Change | Tests |
|---|---|---|---|---|
| 1 | Typing "3" over a pre-filled 5 logged 53 reps. Typing 100 over 97.5 showed "97.5100 kg". | Sam, Will | The keypad shows the pre-filled value selected, and the first key replaces it (D-45 (1), §6.5). | `src/ui/components/session.test.tsx` |
| 2 | A first session on an accessory needed the same load typed on every set: 70 lb three times. | all three | A load typed on a set still to do fills the later sets still to do that were empty or held the same value. Top sets, warm-ups and done sets keep theirs (D-45 (2), §7.6). | `src/core/session.test.ts`, `src/services/completeSet.test.ts` |
| 3 | "Enter the weight you used." showed at the top of the list, out of sight, and wasn't announced. | Sam | Messages show in a fixed alert above the rest bar, and screen readers announce them (D-45 (3), §7.6). | `test/app/session.test.tsx` |
| 4 | A session saved at 20:46 and finished at 07:00 the next day recorded 620 minutes. | Priya | Finish 2 hours or more after the last set ends the session at that set, and the summary says "Ended at 20:46, your last set" (D-45 (4), §7.6, §7.7). | `src/core/session.test.ts`, `src/services/finishSession.test.ts`, `test/app/session.test.tsx`, `test/app/sessionSummary.test.tsx` |
| 5 | On a rest Saturday, Today's header said "Week 2 of 12" while the week strip under it showed week 1. | Will | The current week is the plan week of the latest workout dated today or earlier (D-45 (5), §3.7). | `src/core/schedule/status.test.ts` |
| 6 | A top set and its back-off sets read "4 × 1–3 · 97.5 kg" on Today, Workout detail and the template preview. | Will | One line per group of identical working sets: "Top 1–3 · 97.5 kg", then "3 × 5 · 80 kg" (D-45 (6), §7.2). | `src/core/today.test.ts`, `src/ui/components/today.test.tsx`, `test/app/today.test.tsx`, `test/app/week.test.tsx`, `test/app/template.test.tsx` |
| 7 | The estimate offered only reps 1–5 and RPE 7–10, so its §3.5 guidance could never show. A lifter who did 8 reps had to pick a wrong answer. | Sam | "6+" and "Under 7" choices show the guidance and keep Next disabled (D-45 (7), §7.5). | `test/app/planSetup.test.tsx` |
| 8 | Setup asked a beginner for 1RMs they had never tested, with no word that a guess is fine. | Sam | "Not sure? A cautious guess is fine. You can change it until you log your first workout, and at each cycle review." (D-45 (8), §7.5). Estimating in the first session instead is SRS Open Question 3 (OQ-4). | `test/app/planSetup.test.tsx` |
| 9 | Every "+ Add set" read the same to a screen reader. | Priya | It reads "Add a set to Walking lunge" (D-41 (3)). | `test/app/session.test.tsx` |
| 10 | The exercise ⋯ menu had no "View history". | Will | Added; it opens the skill's page (§7.6). | `test/app/session.test.tsx` |
| 11 | Missed workouts could only be looked at, not done, moved or skipped. Will missed two in week 1. | Will | Today's missed card offers "Do now and push the rest back", "Move this one only" and "Skip" (FR-7.6, D-46). | `src/core/schedule/shift.test.ts`, `src/services/schedule.test.ts`, `src/features/today.test.tsx`, `test/app/today.test.tsx` |
| 12 | The swap picker listed every skill, with no suggestions for the exercise being swapped. | Will | The Skill picker has muscle and equipment filters, and a swap starts filtered to the swapped exercise's primary muscle (FR-1.4, D-49 (f)). | `test/app/session.test.tsx`, `test/app/library.test.tsx` |

### Fixed later, in the UI pass (2026-12-27)

| Finding | Who | Fix |
|---|---|---|
| The estimate's guidance says "try again", but step 3 has only Cancel. Trying again means starting over from the safety step. | Sam | Step 3's Back button reads "Change the weight" and returns to step 2, with the weight kept. |
| The estimate set isn't saved as an ad-hoc "1RM estimate" session (FR-3.3a step 5; `TODO(Slice 6)` in `src/services/recordEstimatedOneRm.ts`). | Sam | Saved as a "1RM estimate" session (Slice 15). |
| Today shows the week twice: "Block 1 · Cycle 1 · Week 1 of 12", then "Week 1 of 12" above the meter. | all three | The meter under the header shows only the bar and its percentage. |
| Before the start date, the week strip calls Monday and Tuesday "rest day" (Sam started on a Wednesday). | Sam | The card says "Your plan starts Wed 16 Sep", and the strip reads "before your plan starts" to screen readers. |
| After a workout without a plan, Today still says "Rest day" and doesn't mention it. | Priya | Today lists it as "Workout done" with its length, and it opens in History. |
| Setup step 2 names slots by week and workout only. Beginner Strength has two phases, so "Week A · Full body A" appears twice. | Sam | The days are listed under their phase's name. |
| Beginner Strength says "Loads step up after every two-week cycle", which reads as automatic. Increases come from Cycle Reviews the lifter confirms (FR-3.8). | Sam | Both beginner templates now say the app suggests increases "for you to confirm" (D-51). |
| "Add warm-up set" adds a row with no load or reps, so both are typed by hand. | Will | Pre-filled halfway to the working load, for 5 reps (D-51, AC-74). |

### Not fixed yet

| Finding | Who | Where it belongs |
|---|---|---|
| The top-set tip says "Pick a weight that lands on the target RPE, then log it honestly. These sets drive your 1RM suggestions." DESIGN §7.6 has different wording. | Will | Copy review (DESIGN §7.16: the product owner reviews tip copy before v1.0). |
| Editing a past session while another is in progress updates the open session's "Last:" line but not its pre-filled loads. Loads are snapshotted at start, as designed, but it surprised Will. | Will | Watch for it in round 2. |

### What a simulation can't show

- Reading the screen mid-set: glare, sweat, chalk, gloves, and one hand on the bar.
- Whether 48 dp targets and the 56 dp tick are easy to hit when tired.
- Rest-timer notifications on a locked phone, Android especially. The D-43 spike is still to run.
- Keep-awake, haptics and battery over an hour's session.
- Layout at 200% text size on a small phone.
- Whether the loads and progression feel right after 1–2 weeks of real training.

## Round 2: real gym (to do)

Train with a development build for 1–2 weeks. Run the Android notification spike (D-43) and
record its result in `docs/SETUP.md`. Log findings here in the same form, with `/spec-change`
for anything that changes the design. The checkpoint is done when this round is.
