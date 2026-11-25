# Handoff — 2026-09-21, sticky HELD items (doc 30 §1.4, "G5b")

Everything below is landed and verified. The fleet runner has no push access
to either remote, so there is no PR link yet — the work is **committed on
`fleet/job-876` in both repos** and the runner publishes from there.

| repo | branch | commit |
|---|---|---|
| `apps/pmd-online` | `fleet/job-876` | `9f44bf5` feat(items): sticky HELD items |
| singularity | `fleet/job-876` | `744dafa5a` feat(pmd-contracts): roster rows carry `heldItemSticky` (+ submodule bump) |

Two commits because the shared Zod contract lives in the SUPERPROJECT
(`libs/pmd-shared/pmd-contracts`) and the client in the submodule. Merge them together:
the client writes a field the old contract would strip.

## What shipped

G5 (2026-09-14) gave the BAG stickiness and left the held slot behind —
`types/pokemon.ts` still hard-coded `heldItem.sticky = false`. This is the
other half.

- **State.** `DungeonEntity.heldItemSticky` for the run,
  `PmdRosterEntry.heldItemSticky` for the save (`pmdRoster` v7, identity
  migration — every step since v1 has been optional). `PmdRosterEntrySchema`
  declares it so sync cannot strip it.
- **Producer.** The Sticky Trap draws ONE seeded `randInt` over candidate
  slots: every clean bag slot, plus the stepper's own clean held item at
  `BALANCE.stickyTrapHeldItemWeight`. Only the leader carries a bag, so an
  ally risks what it is wearing and nothing else.
- **Refusals.** In-dungeon give/swap, the give-target menu, the Trip Trap's
  `dropHeldItem`, and Take/Give in the team dialog — the last by name via
  `story.bag.sticky.heldBlocked` (en/es/ja), with 🔒 + the word on the row.
- **Cure.** The Cleanse Orb sweeps the team as well as the bag.
- **Persistence** is immediate (`HELD_ITEM_STICKY` → `dungeon.scene`), like
  an equip already is, so it survives a reload, a collapse and a sync with
  no run-quicksave field.

## Questions for the owner

Every one of these was decided by taking the canon Explorers of Sky reading
(or doc 30's own wording) and putting the knob where a different answer is a
number rather than a rewrite. Answer in review and nothing here is expensive
to change.

1. **An ALLY stepping on a Sticky Trap now loses its held item.** It used to
   get "Nothing happened to Bulbasaur." EoS says the trap hits the stepper's
   inventory, and only the leader has a bag, so the stepper's held item is
   what is left. Knob: `BALANCE.stickyTrapHeldItemWeight = 0` restores the
   old bag-only behavior exactly (and the seeded stream with it — bag slots
   are numbered first, so at weight 0 the draw is bit-for-bit what it was).
2. **The leader's own held item is one more candidate in the same roll**, at
   the same weight as a bag slot. So a leader with a full bag rarely loses
   the scarf; an ally carrying one thing always does. Raise the weight to
   punish held items specifically.
3. **A stuck held item still WORKS.** Its stat bonus, its immunity and its
   recruit bonus all apply — being glued to a Pokémon is not the same as
   being unusable in a bag. That is the EoS reading and the reason this is a
   separate flag rather than reusing the bag's `sticky`. Say the word if you
   want stuck-means-inert instead; it is one branch in `applyHeldBonuses`.
4. **The Trip Trap cannot shake a stuck item loose.** A Sticky Trap you undo
   by tripping over the next trap would be no trap at all, and
   `dropRandomItem` already skips stuck piles on the bag side.
5. **Refusal, not a dead button.** The team dialog's Take stays focusable and
   `aria-disabled` with the reason readable beside it. A natively disabled
   control cannot answer "why can't I take this?", and the answer has to name
   the Cleanse Orb. Same choice the dungeon bag menu already made — and,
   after the #203 merge, the same one that dialog now makes for the leader's
   two impossible actions, so the refusal reads as house style rather than a
   one-off.
6. **A DOJO bout cannot glue anything on.** The arena lays its own traps
   (`BALANCE.dojoArenaTrapChance`), so the persistence listener is gated on
   `isDojo` — otherwise a mode that promises to cost nothing would hand out a
   permanent, Cleanse-Orb-only penalty with no player action involved.
   `dojo-writes-nothing.spec` guards it. Note this is *asymmetric* with
   `ITEM_GIVEN`, which is NOT dojo-gated today — a held item given during an
   open-mat bout already writes to the real roster. That looks like a
   pre-existing hole; left alone because it is a player action and fixing it
   is a separate call. Flag it if you want it closed.
7. **A PIT run DOES persist it**, matching `ITEM_GIVEN` — "items are real in
   the pit", and the pit copy shares the roster id, so the Power Band that
   gets stuck is the real one.
8. **Enemies are untouched**, per the brief. Nothing sets the flag on a wild,
   so nothing has to clear it either.
9. **Not a save-schema-version bump.** `heldItemSticky` is optional on the
   wire, so a v2 blob without it is a v2 blob with nothing stuck — which is
   every save written before today. `SAVE_SCHEMA_VERSION` stays 2.
10. **`RegisterMirror` was NOT extended.** The mirror is hashed for
    attestations (doc 28), so adding a field there is a server change and a
    hash change. Stickiness is a local run condition, not part of a verified
    identity — a registered Pokémon with a stuck scarf is the same Pokémon.
11. **`types/pokemon.ts` still says `sticky: false`.** That is
    `createDefaultPokemonData`/`DungeonPokemon` — a legacy shape with **zero
    callers**; doc 30 pointed at it, but the live model is `DungeonEntity`.
    Left in place (deleting dead code is its own change) with a comment
    saying where the real flag lives, so the next reader of the doc is not
    sent to it again.

## Merged with `main`, 2026-09-21

`main` moved under this branch while it was in review — #203, #208, #211,
#212 and #201 landed. Merged, never rebased (this branch is published).
Only one file actually conflicted, and it is the interesting one.

**#203 rewrote the team register's rows.** The five per-row buttons became
ONE row button opening an anchored `pmd-row-menu`. The resolution takes
main's row structure verbatim and re-expresses this branch's work in the
vocabulary main introduced, rather than bolting the old buttons back on:

- The 🔒 + "Stuck" marker moved into main's new `.name` line, beside the
  auto-scroll directive and the register seal that now share it.
- `rowAria` carries the marker too. An `aria-label` replaces an element's
  contents for naming, so once the row became one button a glyph left only
  in the DOM would have gone sighted-only.
- The Take refusal is now a **soft-disabled menu item** with
  `story.register.menu.take_refused` under it — exactly the idiom #203
  established for the leader's two impossible actions (`aria-disabled`,
  still focusable, still announced, hint carries the reason). This is the
  same decision as owner-question 5 below, in the new dialog's own voice.
- `take()`/`give()` keep their guards and their `story.bag.sticky.heldBlocked`
  notice: a refused menu item never reaches them, but the give panel's
  swap-back does.
- `sticky-held-items.dialog.spec.ts` drives the menu now instead of the
  buttons it used to click, and gained the aria-label and
  under-the-menu-guard cases the new shape made worth asserting.

Everything else auto-merged and was read rather than assumed. #212's
`tickAllyStatuses` / `allyStatusTickScale` sit beside this branch's
`giveHeldItem` guard and `heldItemSticky` snapshots in `turn-engine.ts` and
`balance.config.ts`; both sides' i18n keys and both sides' doc 30 rows are
present; every file only `main` touched is byte-identical to `origin/main`.

`libs/pmd-shared/pmd-contracts/dist` was **rebuilt, not merged** — it is compiler
output, and this worktree's copy predated `heldItemSticky`.

## Verification run

From `apps/pmd-online`, all green on the merged, committed tree:

- `pnpm exec eslint .`
- `pnpm exec tsc --noEmit -p tsconfig.app.json`
- `npx ng build` — production build, no errors
- `pnpm run test` — 324 files, 4453 tests, incl. the combat-replay golden
- `ng test --watch=false --runner-config vitest-order-probe.config.ts`, and
  again with `PROBE_ORDER=reverse` — both 4453 passed (the singleton-order
  guard from CLAUDE.md)
- `pnpm run validate:content` — 1823 story keys, 0 warnings; trade rules in
  sync
- `libs/pmd-shared/pmd-contracts`: `pnpm run build`

Playwright was not run (fleet jobs skip it, per the job brief). The
`__pmdTestApi.heldItems()` hook was added for whoever does drive a probe:
it reports each party member's held item and whether it is stuck, which is
the held-side twin of `runBagStacks()`.
