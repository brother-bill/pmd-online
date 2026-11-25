# Sudowoodo Wares: emotes drawn as they look, every ware says what it is

Owner playtest 2026-11-21: "for the sudowoodo emotes, I wish we had better
icons for those. some icons are used as emojis, but others use pokemon
portraits, so it should be more detailed in the description for the
wares/emotes as to what is being bought."

The Emotes shelf drew every emote as its registry glyph, and its
description was one line per kind. A Happy Face (your own portrait in a
bubble) and a Bounce (your Pokémon hops, nothing pops up) looked like two
more emoji.

## What changed

- **Every emote is drawn as it will look over your head** (`app-emote-preview`,
  `src/app/features/multiplayer/ui/emote-preview/`). One treatment for all
  three kinds, off the same assets `EmoteStage` uses:
  - `emoji`: the cream speech bubble (the scene's `speech-bubble.ts` look)
    with the glyph in it;
  - `portrait`: that bubble with the team leader's OWN portrait at the row's
    emotion (`emotePortraitTrait`, the face `loadEmotePortrait` picks), never
    a species stand-in;
  - `anim`: no bubble. The leader's sprite at the first animation of the
    row's chain its manifest has, so a species with no Dance shows the Twirl
    or Rotate it will really do.
- **The Buy panel has a stage** (`[pmdShelfPreview]`, a new opt-in slot in
  `PmdItemShelfComponent`, drawn only with `[preview]="true"`, which the
  Wares counter sets while the cursor is on an emote): the leader standing on a shadow, with the
  bubble (and a PMD reaction's `Emote_*` strip beside it) over its head, or
  the animation itself looping. Reduced motion stills it on the middle
  frame.
- **Every ware has a kind label** over its name ("Emote", "Furniture",
  "Cosmetic", "Wallpaper", "Seed", "Mega Stone"…): `wareKindKey` in
  `shop.config.ts`, keys `story.shop.kind.*`. It shows on every counter
  (Kecleon's too), since they all share the shelf.
- **An emote's description says what is bought and how it is used**, named
  on the player's own Pokémon: "An emote: your Pikachu's own portrait pops
  up in a speech bubble over its head, making a Happy Face. It is the face
  of whoever leads your team. Yours for good once bought: it goes on a free
  slot of your emote wheel. Open the wheel with V and pick it to use it, in
  town, in Zosma or in a dungeon." The key follows the input device (V, or
  the pad's LB glyph). Keys: `story.shop.emote.*`.
- The old one-line `story.emote.kind.*` strings are gone (en, es, ja, the
  i18n family registry and `validate-story-keys.ts`).

## Audit of Sudowoodo's emotes: no art to generate

Every emote the Wares counter sells draws from art already on the CDN or
from the glyph the scene itself shows, so **no emote needs a PixelLab icon**:

- 9 portrait emotes (happy, sad, angry, surprised, crying, determined,
  dizzy, inspired, worried): the leader's portrait. The sixteen standard
  emotions are on 53-55 of 55 sampled species, and each row degrades to
  Normal, as the scene does.
- 8 animation emotes (nap, bounce, spin, nod, sigh, sit, flinch, stumble):
  the leader's sprite. Every chain ends at Idle, which every sprite has
  (`emote-registry.spec.ts` holds that).
- 8 emoji emotes (exclaim, angry, sweatdrop, notice, star, gift, zzz,
  thumbsup): a glyph in a bubble is exactly what pops up in the game. The
  four PMD reactions also play their `Emote_*` strip on the stage.

The only fallback is the scene's own: with no leader yet, or a CDN miss,
the preview shows the glyph bubble the scene would show.

## Behavior (decided)

- **The portrait is found by dex number and coat** (`portraitVariantsFor`,
  as `loadSpeciesPortraitUrl` does), never by sprite id: a sprite-less
  species has sprite id '0000', and portrait 0000 is SpriteCollab's
  placeholder Bulbasaur. A shiny leader previews its shiny face.
- **The particle strips' frame geometry is a table** (`EMOTE_PARTICLE_FRAMES`,
  probed on the CDN), so the shop never fetches the 280 KB particle
  manifest. The spec holds its keys to `EMOTE_PARTICLE_SHEETS`.
- **The preview is decorative to a screen reader** (`aria-hidden`): the
  description says in words everything the picture shows.
- **The 2D square and the 3D camp share this dialog**, so there is nothing
  to keep in sync.
- **The emote shelf follows #1697's closed counter.** Emotes are built from
  the save, not from api-time's day stock, but a counter with no stock is
  closed on every tab (#1697), the Emotes tab included. The e2e emote test
  therefore routes the day's stock (`routeWaresStock`) before it opens the
  counter, and the unit block stubs `WaresStockService` open.

## Verification

- Unit: `emote-preview.component.spec.ts`, `emote-preview-art.service.spec.ts`,
  the Wares emote shelf block of `kecleon-shop-dialog.component.spec.ts`,
  `wareKindKey` in `shop.config.spec.ts`, `emotePortraitTrait` in
  `emote-portrait.spec.ts`. `pnpm run lint`, `pnpm exec eslint . --no-cache`
  (a shared exported type changed), `pnpm run typecheck`,
  `pnpm run validate:story-keys` and `pnpm run i18n:state -- --check` pass.
  The branch was rebased onto `main` after #1689 (the trade table on the
  item shelf) and #1690 (`WaresStockService`) landed, with no conflicts.
  On the rebased branch the full unit suite passed (1,571 files, 26,801
  tests), and so did typecheck and `eslint . --no-cache`.
- **Library skew, not this change:** #1690 imports Wares exports
  (`WARES_ERRORS`, `waresStockForDayKey`, the generated `PmdWaresService`)
  that exist in the superproject's `main` but not in the superproject
  commit this worktree was checked out at. Against that older
  `libs/pmd-shared/pmd-contracts` and `libs/contracts`, typecheck fails in
  `wares-stock.*` alone. The checks above ran with the superproject's
  `main` libraries laid over the worktree for the run, then put back. The
  pointer bump that follows the merge resolves it. The runner's typecheck
  failed on this skew (job #6667). The repair moved the superproject's
  `fleet/job-6616` onto its `main`: its two commits moved the pmd-online
  pointer and moved it back, a net diff of nothing, and the branch was never
  published. With `main`'s libraries typecheck passes as is.
- **Merged with #1697** (Wares shelves from api-time's day stock), merged
  rather than rebased because the pull request was under review. Three
  files conflicted, each because both sides appended to it: the dialog
  spec (both `describe` blocks kept whole), `wares-shelves.spec.ts` (both
  sets of tests kept, header points 1-4), and `shop.config.ts` imports
  (#1697's removals kept, `isFlowerRow` added). `pnpm run i18n:state`
  found the merged translation state already reconciled.
- **Merged with #1704, #1711, #1712 and #1714.** #1704 (the Wares heading)
  conflicted the same way: both e2e headers kept (points 4 and 5) and both
  dialog `describe` blocks. #1711 merged cleanly but its Trade Post DOM
  golden caught a real interaction: the shelf drew an empty preview box on
  every consumer. The slot is now opt-in (`preview`), so the Trade Post's
  markup is exactly what its golden recorded, and the golden is untouched.
  #1714 fixed `ui-colours.config.spec.ts`'s two token checks, which failed
  on `main` itself (a spelled-out fallback in `zosma-row.component.ts`).
- e2e: the fifth test in `e2e/tests/wares-shelves.spec.ts` (a serial
  file) opens the Emotes shelf on the live CDN, checks every cell is a
  preview and none a bare glyph, the kind label, the stage drawing the
  leader's real sprite and portrait, and the description. It attaches a
  screenshot of each.
- **Not run here: Playwright and the screenshots.** A fleet job cannot run
  Playwright (`config/fleet-e2e-guard.mjs` refuses at config load, and
  PROJECT.md DoD 5 exempts fleet jobs), so nothing in this job was checked
  in a real browser and `docs/review/wares-emote-previews/` does not exist
  yet. To capture the shots from a box that may run Playwright:

  ```bash
  pnpm run e2e:build
  cd e2e && PMD_E2E_ASSETS=live npx playwright test wares-shelves
  ```

  then save the `emotes-shelf-*` attachments at 2560×1440 and 390×844 under
  `docs/review/wares-emote-previews/`.

## Left for later

- es and ja for `story.shop.kind.*` and `story.shop.emote.*`.
- The scene's own portrait bubble (`scene-emote-stage.ts` →
  `loadEmotePortrait`) still looks portraits up by sprite id and the default
  coat. A sprite-less leader would show the placeholder Bulbasaur there,
  and a shiny one its base face. The preview already does it by dex and
  coat. The scene should follow.
- The 390×844 layout of the Buy panel with the 112px stage under it is
  unchecked on screen.
