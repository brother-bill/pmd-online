# Handoff — 2026-09-21, sticky HELD items (doc 30 §1.4, "G5b")

Everything below is landed and verified. The fleet runner has no push access
to either remote, so there is no PR link yet — the work is **committed on
`fleet/job-876` in both repos** and the runner publishes from there.

| repo | branch | commit |
|---|---|---|
| `apps/pmd-online` | `fleet/job-876` | `9f44bf5` feat(items): sticky HELD items |
| singularity | `fleet/job-876` | `744dafa5a` feat(pmd-contracts): roster rows carry `heldItemSticky` (+ submodule bump) |

Two commits because the shared Zod contract lives in the SUPERPROJECT
(`libs/pmd-contracts`) and the client in the submodule. Merge them together:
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
   old bag-only behaviour exactly (and the seeded stream with it — bag slots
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
5. **Refusal, not a dead button.** The team dialog keeps Take focusable and
   `aria-disabled`, and says why on activation. A disabled control cannot
   answer "why can't I take this?", and the answer has to name the Cleanse
   Orb. Same choice the dungeon bag menu already made.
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

## Verification run

From `apps/pmd-online`, all green on the committed tree:

- `pnpm exec eslint .`
- `pnpm exec tsc --noEmit -p tsconfig.app.json`
- `pnpm run test` — 318 files, 4327 tests, incl. the combat-replay golden
- `ng test --watch=false --runner-config vitest-order-probe.config.ts`, and
  again with `PROBE_ORDER=reverse` — both 4327 passed (the singleton-order
  guard from CLAUDE.md)
- `pnpm run validate:story-keys` — 1798 keys, 0 warnings
- `libs/pmd-contracts`: `pnpm run build`

Playwright was not run (fleet jobs skip it, per the job brief). The
`__pmdTestApi.heldItems()` hook was added for whoever does drive a probe:
it reports each party member's held item and whether it is stuck, which is
the held-side twin of `runBagStacks()`.
