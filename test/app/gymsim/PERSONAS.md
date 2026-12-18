# Gym-test personas

Three lifters who use the app through its real screens, on an in-memory database with a fake
clock (`harness.tsx`). Each one presses the parts of the app most likely to fail them. The
findings and what changed are in `docs/GYM_TEST.md`.

Run them with `npx jest test/app/gymsim`. Set `GYMSIM_OUT` to a folder to get each persona's
walkthrough as Markdown, with a text dump of every screen they look at.

## Sam, a beginner (`sam.test.tsx`)

- New to barbells. Uses pounds. Has never tested a max.
- Installs on a Wednesday evening and wants to start that night, not next Monday.
- Picks Beginner Strength. Types guesses for bench and press, and uses "Estimate it for me" for
  the deadlift.
- Stresses: onboarding, plan setup, the estimate flow, the keypad, first-time loads on
  accessories, tips, and ticking a set before entering its weight.
- Later, at the end of cycle 1, he leaves the review for later, then keeps everything. At the end
  of cycle 2 he takes "Increase all" straight from the workout summary.
- Stresses: the review banner, the first-review tip, pound rules (C-8), the summary leading into
  the review, and cycle 3's loads.

## Will, an intermediate lifter (`will.test.tsx`)

- Trains 4 days a week, upper/lower, in kilograms, before work.
- Each main lift has an RPE top set followed by back-off sets. Accessories use double
  progression.
- Adds a warm-up set and then deletes it, raises the top set, swaps a busy machine, and misses
  two workouts in week 1. He skips the first from the missed card and leaves the second.
- Leaves a week 2 session open to fix last week's rows in History, then comes back to it.
- Stresses: top sets on Today and in a session, the exercise menu, double progression, the
  week header on rest days, the missed card, editing a past session while another is in
  progress.

## Priya, a busy parent (`priya.test.tsx`)

- Trains when she can, in kilograms, on Beginner Hypertrophy.
- Her phone dies mid-set. She discards a workout when her toddler needs her, saves another at
  night and finishes it the next morning, and logs a hotel-gym workout without a plan.
- Stresses: crash recovery, a required RPE left unpicked, discard, sessions left open overnight,
  ad-hoc workouts, adding sets.
