# Set Out Exploring: the selected event, explained

Owner playtest 2026-11-21: a new player could not tell why Jirachi had
appeared, why its week is seven days long, or when the weekly raid ends.
Set Out Exploring's detail now carries an event panel for the selected
event, right under the banner.

## What it shows

- **The weekly raid** (the Events tab's raid row):
  - this week's raid by name;
  - a live countdown to when it rotates (Monday 02:00 New York), with that
    instant in the player's own time zone ("Mon 2:00 AM" in New York, "Mon
    4:00 PM" in Tokyo);
  - the next week's raid;
  - what a raid and a raid week are, and what the player gets;
  - whether this week is already claimed, and a note when the times come
    from the device's clock (offline).
- **Jirachi's Week** (Wish Cave from any tab, while the week is on):
  - which day it is and how many are left;
  - a countdown to the next day's scene, and to the earliest moment the
    last day can come;
  - where a scene that is ready now plays;
  - a note when day 7 waits on Sky Tower;
  - what Jirachi is, why it woke and why it stays seven days, what the
    week gives the player, and what happens when it ends.
- **Both** end on "Read more in the handbook". That opens the Journal over
  the gate at a new wiki section, `events` ("Events: the weekly raid &
  Jirachi's Week", with the raid rotation table built from
  `RAID_SCHEDULE`).

## Where it lives

- `src/app/features/dungeon/ui/dialog/set-out-dialog/detail/event-panel.ts`:
  pure builders (`raidEventPanel`, `jirachiEventPanel`, `formatCountdown`,
  `formatLocalTime`). Its spec is `event-panel.spec.ts`.
- `src/app/shared/lib/time/game-week.ts`: `nextGameWeekRollover`, the
  week's twin of pmd-contracts' `nextGameDayRollover`. Its spec is
  `game-week.spec.ts`.
- `set-out-detail.component.ts` renders the panel (`eventPanel` input,
  `openWiki` output). `set-out-dialog.component.ts` builds it from the
  selection. It ticks a `now` signal off `ServerClock.now()` once a
  second, loads `StoryDirectorService.jirachiWeek()` and the Sky Tower
  beat, and opens the handbook through `HANDBOOK`.
- Strings: `set_out.event_panel.*` in `public/i18n/en.json`. The manifest
  was refreshed with `pnpm run i18n:state`. es and ja have no rows yet.
- Wiki: the `events` section in `src/app/features/wiki/wiki.content.ts`,
  linked from the features list. `wiki.content.spec.ts` pins the id.

## Behavior (decided)

- **Times come from the clock that schedules each event.** That is
  `ServerClock.now()`: the server's time when synced, the device's
  offline. The raid's week is `gameWeekKey`, so it rotates at Monday 02:00
  New York. Jirachi's days run on the game day, which rolls at 02:00 New
  York. Every instant is written with `Intl.DateTimeFormat` in the
  device's own zone and the active language.
- **The next raid is the built-in rotation's** (`raidForWeekKey` of the
  next week key). api-time serves the same schedule and no override
  exists yet. It is left out if it would name the same boss.
- **Jirachi's end is "at the earliest".** Days never skip and never
  expire, so the countdown is to the earliest game day the last scene can
  play: one more rollover per scene still to play, counted from tomorrow
  if today's scene has played. While day 7 waits on Sky Tower there is no
  countdown, only the reason. Until the director answers, the panel
  explains the week but shows no countdown, rather than a wrong one.
- **The panel shows on Wish Cave from any tab** while the week is on, not
  only on the Events row. It is the same place and the same week.
- **On a phone, a shut Wish Cave still opens its detail page.** The narrow
  layout shows the detail only for a chosen row, and a shut place could
  not be chosen, so the explanation was out of reach. A shut place that
  carries an event panel can now be chosen there. Enter stays off
  (`aria-disabled`, "no place"), and Back returns to the list. Wide
  layouts show the detail on selection, as before.
- **Nothing in the panel is a live region.** The countdowns tick each
  second. A screen reader reads them when it reaches them, not on every
  tick. Each instant is also a `<time datetime>`.
- **The helper lives in the app, not pmd-contracts.** pmd-online is a
  submodule, and a change in the superproject's lib might not travel with
  this branch. `nextGameWeekRollover` can move into `game-day.ts` later,
  beside `nextGameDayRollover`.
- **The raid row's name is keyed now.** It uses `set_out.event_panel.raid.name`
  ("{{boss}} Raid"), where it was an English template in code before. The
  English reads the same.
- **Fit:** the panel is inside the detail's own scroller, so it never
  grows the pane. The footer with Enter stays put at every size, and the
  "More below" cue covers the overflow.

## Verification

- `pnpm run test:dir` over `set-out-dialog/` and `wiki/`: green. The
  dialog spec adds six cases: the raid's panel and countdown on a pinned
  clock, Read more, no panel on the Pit, Jirachi's countdowns, Sky Tower,
  and the phone's detail page for a shut Wish Cave.
- `pnpm run typecheck`, `pnpm run lint`, `pnpm run i18n:state -- --check`,
  `pnpm run validate:story-keys` and `pnpm run test` (full suite) were run
  before commit. The results are in the job's final report.
- **Not run here: Playwright and the screenshots.** A fleet job cannot run
  Playwright (`config/fleet-e2e-guard.mjs` refuses at config load), so
  nothing in this job was checked in a real browser. The new e2e spec,
  `e2e/tests/gate-event-panel.spec.ts`, does that check. It asserts Enter
  stays inside the window at 2560×1440, 1280×720 and 390×844 with the
  panel showing, for both events, and that Read more opens the Journal at
  `#events` over the gate. It attaches a screenshot per size, and writes
  them to a folder when `PMD_REVIEW_DIR` is set. To capture the review
  shots from a box that may run Playwright:

  ```bash
  pnpm run e2e:build
  cd e2e && PMD_E2E_ASSETS=live PMD_REVIEW_DIR=../docs/review/set-out-event-panel \
    npx playwright test gate-event-panel
  ```

## Left for later

- es and ja translations of `set_out.event_panel.*`.
