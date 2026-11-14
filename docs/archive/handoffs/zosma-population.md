# pmd-online: the population counts move into the Zosma row, and Zosma explains itself

Owner feedback, 2026-11-03, plus the owner's addition the same day (keep a
short-lived "X online" badge in the square).

## What a player sees

| | Before | After |
|---|---|---|
| Square, top right | "1,234 trainers · 37 online · 12 in town", always | "37 online", up for 5 s once the square is seen, then a 0.8 s fade, then gone. Under reduced motion it skips the fade and is gone at the same moment |
| Play Together and the world roster, Zosma row | "Zosma 23/50" and Join | The same, plus two stats, "1,234 rescue teams" and "37 players online", and a "What is Zosma?" disclosure under the buttons |
| Title footer | "1,234 trainers · 37 online" | "1,234 rescue teams · 37 players online" |

The live count still hides under `BALANCE.presence.liveCountShownFrom` (3)
everywhere. "In town" is dropped, because the Zosma row already shows it as
"Zosma 23/50". The API fields are unchanged (`totalTrainers`, `online`), and
only the words a player reads changed.

## Screenshots (`docs/archive/pr-media/zosma-population/`)

e2e build, 1280×720, with `/api/pmd/population` and the relay's `/worlds`
stubbed (`online: 37`, `totalTrainers: 1234`, Zosma 23/50).

1. `1-hub-badge-entering.png`: the square on arrival, with the badge under the clock.
2. `2-hub-badge-fading.png`: the same badge mid-fade (a screencast frame at opacity 0.71).
3. `3-hub-badge-hidden.png`: the square after the fade, with no badge.
4. `4-party-dialog.png`: Play Together, with the Zosma row's two stats and the closed explainer.
5. `5-party-dialog-explainer-open.png`: the explainer opened by keyboard, with the summary showing the gold focus ring.
6. `6-world-roster.png`: Who's here, the world roster, with the same row.
7. `7-world-roster-explainer-open.png`: the roster with the explainer open.
8. `8-title-footer.png`: the title footer's new wording.

## Behavior (decided)

- **The explainer is a disclosure, not a hover tooltip.** It is ngx-ui's
  `details[libDisclosure]` with `<summary tabindex="0">`. The tabindex is
  what the dialog's pad walk stops on (`FOCUSABLE_SELECTOR`), the same way
  the Daily Dig's rules work. It opens by pointer, tap, Enter or Space and
  the pad. It stays open while being read, works on touch, and needed no
  new ngx-ui primitive. ngx-ui's `libTooltip` shows on hover and focus only,
  which leaves out touch and makes a four-paragraph message hard to read.
- **The explainer's content** (en, with es and ja to match): Zosma is the
  shared online town where you see other players' Pokémon and they see
  yours. Strangers see a pseudonym like "Brave Charizard #4821", never your
  team name. You can use emotes and chat, and mute & hide anyone. Joining
  never changes your save, and chat is never stored (doc 50 §11). You can
  leave anytime, and your party stays together (`leaveWorld` never touches
  the party).
- **The badge's clock starts when the square can be seen**: when the
  loading curtain is gone or fading off, and a count at or above the floor
  has come back. Every publish of the square by `SceneService` is a new
  visit, so the badge comes back on every entry. The count is polled only
  until the badge is done.
- **Timing** is `BALANCE.presence.hubOnlineBadge` (`shownMs: 5000`,
  `fadeMs: 800`).
- **Translations**: `population.*` had English rows only, and es and ja are
  now added. The new `story.zosma.row.stats` and `story.zosma.row.about.*`
  keys have rows in all three packs. `pnpm run i18n:state` was run.

## Tests

- Unit: `population.spec.ts` (two stats, the badge text, a check that no
  pack row says "trainer"), `hub-online-badge.component.spec.ts`
  (entering → fading → hidden, reduced motion, the curtain, the late
  count, the floor, re-entry, the watch lifetime) and
  `zosma-row.component.spec.ts` (the stats, the floor, the watch, the
  disclosure, its tabindex, and its presence on every face).
- e2e (not run here: fleet jobs cannot run Playwright): `player-counter`
  now reads the title's new wording and the badge appearing and leaving.
  `zosma-party` gains a first test that reads the row's two stats and opens
  and closes the explainer by keyboard.
