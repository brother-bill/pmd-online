# 99. April Fools' Day: what reads or looks different on April 1

_Provenance: **built** (fleet job 11100, 2026-12-22). A player suggested the
first row in-game on 2026-12-19. The owner said yes on 2026-12-21, "text
only", and asked for one document that lists every April Fools' change over
the years. This is that list._

## The rule

**Every April Fools' change is text or visual only.** (owner, 2026-12-21)

- It never changes what a player can do, win, lose, find or buy: no item, no
  stat, no odds, no price, no reward, no dialog that asks for something.
- It never touches a seeded run, a replay or a party. The swap happens where
  the thing is drawn. What is stored, sent to other players or replayed is
  the ordinary line, and no joke draws from the run's random numbers.
- It never hides information a player needs. A reworded warning is still a
  warning: it keeps its color, its glyph and its place in the log, and it is
  still read aloud.
- It lasts one **game day**: April 1 from 02:00 to 02:00 New York time, on
  the game's own clock (`GAME_CLOCK.gameDay()`), the same day the daily board
  turns over on. Nothing is switched on or off by hand.
- It does not name the game or show a joke comes from, and it does not use
  its art or sound.

## The changes

| Change | Where | Ordinary | On April 1 | Since |
|---|---|---|---|---|
| The line for a wild Pokémon arriving on the floor | The dungeon log, the log read aloud, the defeat dialog's log and Last Expedition | "Something is stirring..." | "your taking too long" (the misspelling is the joke: do not correct it) | 2027 |

In the other languages the same line reads "estas tardando demasiado"
(Spanish, its accent left off on purpose) and "じかん かけすぎだよ" (Japanese).

**Left alone (decided):** the floor's turn-limit warning, "Something's
stirring…" (`story.dungeon.wind.stirring`), is a different line. It tells the
player the wind is coming, so it keeps its words all year.

## Adding one

`src/app/shared/lib/april-fools/april-fools.ts` is the one place that knows
the date. For a reworded dungeon log line:

1. Add the joke's own key beside the ordinary one in all three packs, then
   run `pnpm run i18n:state`.
2. Add the pair to `APRIL_FOOLS_KEYS`.
3. Add a row to the table above.

The three places that draw the log already go through
`aprilFoolsTranslate`. Text drawn anywhere else wraps its own translate call
with it, and a visual change asks `isAprilFools(gameDay)`.

A line still on screen when the day turns over follows the new day, because
the log is translated when it is drawn. After April 1, an old run's log shows
the ordinary words.

## Open items

- none (nothing left undone: the one change asked for is built, and a new idea becomes its own ticket)
