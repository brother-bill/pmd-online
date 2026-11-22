# Set Out Exploring on a phone: every shut row opens its detail page

Operator run of `e2e/tests/gate-event-panel.spec.ts` on main c70f9a029
(2026-11-22, after #1683). Code:
`src/app/features/dungeon/ui/dialog/set-out-dialog/`.

## The cause

The Jirachi's Week row (Wish Cave, still shut) carried
`aria-disabled="true"`, because every shut dungeon row did. #1683 already
let a shut place with an event panel open its detail page on a phone
(`choose`), and a real tap, Enter or the pad's A did reach it. Two
things still treated the row as disabled:

- **Playwright:** `click()` waits for the element to be "visible, enabled
  and stable", and `aria-disabled="true"` counts as not enabled, so the
  spec's `row.click()` waited out its 90s with the list on screen. A
  standalone probe on Playwright 1.60 confirmed it: the same button is
  refused with the attribute and clicked without it.
- **A screen reader:** the row was announced as disabled, though choosing
  it opens a page.

A shut place with no event did nothing at all on a phone, so its lock
reason could not be read there. Neither could a shut act's, and an open
region on the Regions tab moved focus to a Visit button on the hidden
detail page.

## What changed

- `choose`: on the narrow layout every row that is not a fold arms its
  detail page: any dungeon (shut or open), any region to visit, and a shut
  act. Folds (a region or route header, an open act) still fold. Enter
  stays `aria-disabled` while nothing can be entered (`info()` is null).
  Side by side nothing changed: a shut row does nothing, since the detail
  beside the list already shows the cursor's row.
- `aria-disabled` on a place row is `isInert(row)`: a shut dungeon on the
  wide layout only. The row's line still says "Locked: …".
- An open region chosen on a phone arms the page and puts focus on its
  Visit button (`arm(id, 'action')`), not on the heading.
- The name rule (below): `isNamed(row)` for the row's `.name`, and
  `gateDetail`'s new `shutName` input for the detail's heading.
- A shut place's row line keeps the event's own note before the lock:
  "Jirachi’s Week · … · Locked: Travel to The Spine of the Sky first".
- The e2e spec is unchanged. The product was wrong, not the spec.

## Behavior (decided)

- **The name rule:** a shut place reads "???" until the game has named it
  to the player. An event that is on now names its place: the event panel
  and the event's story both say "Wish Cave". So while an event is on a
  shut place, its row (on every tab), and the detail's heading, show the
  place's real name. The lock kicker and the lock reason still show, and
  no facts tiles do (nothing that would spoil it). With no event on it, a
  shut place stays "???" on the row and in the heading, as before.
- "Any row" on a phone means any row that is not a fold. A fold's detail is
  a fold hint, and the press already does what that hint says.
- No new strings: the row line joins existing keys
  (`set_out.event.*`, `set_out.row.locked`).

## Tests

- `set-out-dialog.component.spec.ts`: on a phone the Wish Cave row is not
  `aria-disabled`, and it opens the detail page by tap and by the pad's A,
  with B returning focus to the row. A shut place with no event, and a shut
  act, each open a detail page with the lock kicker and Enter off. Side by
  side a shut row is `aria-disabled` and a click chooses nothing. Wish
  Cave is named on its row and in the heading during the week, with the
  event and the lock in its line, and a place with no event stays "???".
- `gate-detail.spec.ts`: `shutName` heads a shut door that is still
  `locked`, with no tiles.
- `pnpm run lint`, `pnpm run typecheck` and `pnpm run test` (1595 files,
  27462 tests) are green. The e2e spec could not run here, because the
  fleet guard refuses Playwright at config load, so `gate-event-panel` needs
  a CI or operator run to confirm.
