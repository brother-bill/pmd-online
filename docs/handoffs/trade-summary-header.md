# Trade summary step header (`app-pmd-trade-summary`)

`src/app/shared/components/trade-summary/trade-summary.component.ts`, with its
spec beside it. Nothing mounts it yet: the Trade Post (`features/town`) and
the party trade dialog (`features/multiplayer`) adopt it next.

## Inputs

- `give`, `get`: `TradeSummaryLine[]` (`item` / `pokemon` / `poke` / `count`).
- `with`: a counterparty label, or null ("No one yet").
- `status`: `{ text, tone }`, tone one of `idle | waiting | ready | done | refused`.
- `step`: optional `{ index, total, name }`, read as "Step n of m: name".
- `emptyGive`, `emptyGet`: optional overrides (already translated) for the
  authored empty-side lines.

## Behavior (decided)

- **Item without art:** a 📦 glyph (`TRADE_SUMMARY_ITEM_GLYPH`), in the item
  tile's glyph box, both for an id with no icon chain and for an icon whose
  every link failed. Never a "?".
- **Status tone:** the caller's words always show; the tone adds an
  `aria-hidden` glyph (⏳ waiting, ✓ ready, 🤝 done, ✕ refused, none for idle)
  and a color token (`--pmd-info`, `--pmd-ok`, `--pmd-warn`) after them.
- **Pokémon level** is in the line's words ("Eevee, Lv. 12"), so the face
  shows no level badge. While its portrait loads, `app-pokemon-icon` shows
  its own "?" placeholder, as everywhere else it is used.
- **Empty sides:** "Nothing yet. Pick something from the list" (give) and
  "Nothing yet. What you get shows here" (get), unless the caller passes its own.
- **Layout:** a named container query on the host (`trade-summary`). Two by
  two below 560px of the pane's inner width, one row of four from there up.
  The query follows the pane, not the window, so a 390px phone pane stacks
  and a 2560x1440 dialog sits in one row.
- The visually hidden heading is an `h3`, because the dialog's title is the `h2`.
- Item names and species stay registry English (the content rules).

## Strings

`story.tradeSummary.*` in `en.json` only. `pnpm run i18n:state` was run
anyway, because `--check` asks for the manifest to record new en keys too
(13 changes).

## Verification

- `pnpm run test:dir src/app/shared/components/trade-summary`: 20 passed.
- `pnpm run lint`: 0 errors. `pnpm exec eslint . --no-cache` (with the lint
  script's 6 GiB heap, because the bare command ran out of memory): 0 errors.
- `pnpm run typecheck`, `pnpm run validate:story-keys` and
  `pnpm run i18n:state -- --check`: pass.
- Not checked in a browser: the 2x2 and one-row layout (jsdom has no
  container queries, and a fleet job cannot run Playwright). Look at it in
  the first dialog that adopts the header.
