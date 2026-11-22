# pmd-online: Smeargle's look studio in the square (owner playtest 2026-11-21)

Owner: "smeargle in the town square, is infront of his booth/shop, although
maybe he doesn't belong there, he just stands there and says random things,
not sure what to do with this spot in the plaza." The operator's call, for
the owner to confirm in review: Smeargle the painter keeps the square's look
studio. He stands BEHIND the counter, facing the plaza; `[E]` across it is
one short greeting and then the player's own card, open in Edit look (the
existing cosmetics editor with its live preview); his old lines are idle
chatter over his head while nobody is talking to him.

## Which booth, and whether anything else claims it

On v5 (every player's square) Smeargle was carried across from the shipped
square's leaf-house doorstep by the presence map and nudged to (755,511):
on the plaza in front of `counter-lampkeepers`, the keeperless counter
before the south-east round house. No station and no keeper stands there,
and no design doc gives that counter a feature (grepped `docs/` and the
superproject's `docs/`). The art export's ids name the round house
`guild-ampharos`, but Ampharos's guild desk stands out on the crossroads
(`guild` in `SQUARE_STATIONS`, "no counter in front of him") and nothing
moved it. So the counter is the studio.

## What changed

| File | Change |
|---|---|
| `square-pois.ts` | Smeargle's row: `prompt: 'story.square.studio.prompt'` ("{{name}}'s Look Studio") and `cast: 'studio'` (two new optional `SquareTownsfolk` fields), three new greetings as his talk lines, and `SQUARE_STUDIO_KEY`. His shipped-square spot is unchanged: that painting has no counter there |
| `square-v5-layout.ts` | `SQUARE_V5_TOWNSFOLK_SPOTS` (Smeargle at (760,479), facing down, held only while `counter-lampkeepers` is still at (731,483) with foot row 504) and `v5TownsfolkSpots`; `contractTownsfolk` takes them as `extra` spots |
| `square-layout.ts` | v5's `townsfolk` passes those spots in |
| `hub-world.scene.ts` | `interactWith` routes `SQUARE_STUDIO_KEY` to `visitStudio`: the greeting through the ordinary talk runner, then `storySay.close()` and `openOwnCard('key', { editLook: true })`. `squareChatterHost` adds townsfolk with a cast id to the station chatter host, and holds the square quiet while a player card is up |
| `district.scene.ts` | `openOwnCard` / `putUpOwnCard` pass `PlayerCardOpenOptions` through |
| `player-card.service.ts` | `PlayerCardOpenOptions.editLook`, `opensInLook` (own cards only, per opening, cleared on close) |
| `player-card.component.ts` | A new opening with `opensInLook` runs `toggleLook()` once |
| `hub-chatter.ts` | Cast `studio` (Smeargle) and four one-line entries: his three old lines and one about the counter |
| `public/i18n/{en,es,ja}.json`, `i18n/translation-state.json` | `story.square.studio.prompt`, `story.cast.studio.name`, `story.chatter.smeargle-{brushstrokes,xatu,dusk,studio}.1`; `story.square.townsfolk.smeargle.1-3` are the greetings now. The three old lines moved with their es and ja text |
| `docs/design/60-character-bible.md` | Smeargle's row says where he is and which keys are which |
| Specs | new `square-studio.spec.ts` (placement, not standable behind the counter, depth against the counter and the house, the prompt offered from the plaza and no station losing its prompt, the spot dropped when the counter moves, the row's label, speaker and chatter), new `hub-studio.spec.ts` (the press: greeting, box shut, card in Edit look, and each refusal; the chatter host's earshot, anchor and quiet), `player-card.service.spec.ts` and `player-card.component.spec.ts` (opening in Edit look), new e2e `e2e/tests/smeargle-studio.spec.ts` |
| `docs/review/smeargle-look-studio/` | Before and after composites of the booth from the CDN's own files, with why they are not screenshots |

## Behavior (decided)

- **A townsfolk with a door, not a station.** Making the studio a station
  would add a key to v5's contract-driven station table and to the presence
  map's anchors (which would move how peers' positions cross between the
  squares), and the 64 px station rules. It follows the mailbox's precedent
  instead: an interactable whose `[E]` does more than talk, special-cased in
  `HubWorldScene.interactWith`.
- **Placement**: on the counter's center line (x 760), 5 px above its top
  edge (row 484), facing down, as Persian stands behind the bank's counter.
  His feet are inside the counter's collider, so nobody walks round to him;
  the counter draws over his legs. The spot is the app's (the contract names
  no `ambient` spots) and drops if a re-export moves the counter.
- **The greeting is the talk.** Three short lines cycling, each signed
  "Signed, Smeargle." (doc 68's dashless signature). The press is a `key`
  opening whatever device pressed it, so focus moves into the card: the
  player came to choose a look. A greeting that did not play, a visit that
  ended under it, a cutscene, or chat or the Tab menu taking input after it
  open nothing.
- **The story box is closed by hand** before the card goes up, because it
  only schedules its close (a macrotask) when a line ends, and the card is
  refused while a dialog is open.
- **Idle barks are the town's chatter**, not a second bubble system: cast id
  `studio`, anchored on his own sprite, same cooldown, earshot (96 px) and
  one-bubble rule as the keepers. `HubCastId`'s comment now says `studio` is
  the one non-station cast id.
- **The square's chatter waits while any player card is up**, so Smeargle
  does not talk over the look he is helping choose.
- **Nothing new to own or buy.** The studio is Edit look over the pieces the
  player already may wear; no shop, no prices.
- **Translations**: the moved lines keep their es and ja text; the new
  prompt, greetings, cast name and counter line were written in es and ja
  here (Smeargle as ドーブル with ボク, signature as "ドーブルより", as the
  other signed notices do).
- **The shipped square** (the fallback painting) keeps him on the leaf-house
  doorstep facing left, where it draws no counter; the studio's press works
  there too.

## Verification

- `pnpm run typecheck`: clean.
- `pnpm run test:dir` over `features/town`, `shared/config/town`,
  `features/story/services`, `core/scenes/district-kit` and
  `i18n-keys.spec.ts`: green, then the full `pnpm run test`: 1574 files,
  26824 tests passed, 17 skipped.
- `pnpm run lint` and `pnpm exec eslint . --no-cache` (an exported type in
  `shared/config/town` changed; the uncached run needed
  `NODE_OPTIONS=--max-old-space-size=6144`, it died on the default heap):
  green.
- `pnpm run i18n:state -- --check` and `pnpm run validate:story-keys`: green.
- **Not run: Playwright.** Refused in fleet jobs (`config/fleet-e2e-guard.mjs`),
  so `smeargle-studio.spec.ts` was typechecked, not run, and the review
  images are composites (`docs/review/smeargle-look-studio/README.md`).

## Questions for the owner

- Is the studio the right job for this spot? (The operator's call.) The
  alternative the brief named was to move him elsewhere; the counter would
  then stand empty again.
