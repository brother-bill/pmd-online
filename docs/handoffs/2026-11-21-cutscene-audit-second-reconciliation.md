# pmd-online: the cutscene staging audit reconciled after the seventeen scenes (2026-11-21)

#4576 staged the seventeen scenes `docs/audit/2026-11-20-cutscene-staging.md`
still counted as `dialogue-only` or `tint-only` (tickets 1 and 3 to 10; ticket
2, #1660, was the floor-encounter runner). This reconciles the audit, the
Script tab's catalog and en.json with what landed. Read against `1d6b64f0e`.

## What changed

- **The audit.** I read each of the seventeen scenes in its play function or
  spec and set its row's staging, talks-off-stage, verdict and filed
  columns, with the PR number from `git log`. Also updated:
  - both count tables and the ranked list (old verdicts struck through);
  - the Keeper family's floor-encounter rows;
  - "What the Keeper runner can stage" and "What it cannot stage";
  - the four doc-comment promises, "Next" and "Re-measuring".

  A new section, "Reconciled 2026-11-21: the seventeen after them", gives
  the scene-by-scene reading. The count is zero `dialogue-only` and zero
  `tint-only`.
- **The Script tab** (`story-script-catalog.ts`). The hand-written `stage()`
  notes and `where` text of the eight town scenes are rewritten to say what
  plays:
  - the Long Walk (now at the Skyreach waystation);
  - Charizard's letter and the charter;
  - both re-asks, the well, the chat intro and the plea.

  The re-asks are now one conditional: in a party the company line replaces
  the ask. That is what `playSquareReask` does, so the catalog no longer
  lists the company line and the choice together.
- **en.json.** Three rows are removed, the Long Walk's narrations that #1661
  took out of the scene: `story.act3.long-walk.open.1`, `.chime.0` and
  `.hand.1`. `pnpm run i18n:state` dropped their three records from
  `i18n/translation-state.json`. Three kept lines were shortened where the
  staging plainly shows what they said:
  - `story.act3.long-walk.1`: "(not looking at you)" is cut. The Partner
    faces up the stair until its last count line.
  - `story.act4.well.open.1`: "Dusk." and "Ho-Oh lands on the rim and looks
    at it" are cut. The grade is up, Ho-Oh hovers over the bell looking at
    it, and it never lands.
  - `story.act4.well.close.1`: "Ho-Oh flies home" is cut. It has flown off
    the frame before the line.
- **The Long Walk spec** (`region/skyreach-long-walk-cutscene.spec.ts`)
  named the three removed keys to assert they were not said. It now asserts
  the scene's table has no narrator line at all, which holds the same thing
  without naming rows that no longer exist. A comment in
  `skyreach-long-walk-cutscene.ts` quoted the cut parenthetical, and it now
  says it in words.

## Behavior (decided)

- **The Long Walk moved tables.** It plays on the Skyreach Steps map, so its
  reading is in the second table, renamed "The districts and the Skyreach
  Steps" (11). A pointer row stays in the square's table, which counts 47.
- **Verdicts.**
  - The re-asks and the chat intro are `light`. Nobody walks except the
    Partner's 16px step on a "go", and the chat intro spawns nobody: Ampharos
    is the desk's own keeper.
  - The letter is `staged` under the first reconciliation's allowance for
    people standing still. It would be `light` on the strict wording, and the
    audit says so.
- **#1602 is in too.** Walking the Keeper specs for directions turned up
  Arceus, Darkrai and Dialga, staged by #1602 on 2026-11-20, which neither
  reading had counted. Their rows and the flat count (131 of 154, was 134)
  are updated, because "What it cannot stage" would be false without them.
  Arceus and Darkrai are `staged` now, and Dialga stays `light`.
- **No other rows were removed.** A scan of every en.json `story.*` key for
  a quoted literal in `src/`, `e2e/` and `scripts/` found no other row the
  tickets left unused. It compared `ff26c95a4` (before #1658) with `HEAD`:
  the same 2,531 keys carry no literal at both, and those are template-built
  families. The mouth's `condemn` keys are still read by `DARKRAI_MOUTH`.
- **The es and ja packs** carry no Act 3 or Act 4 story rows, so they were
  not touched and nothing went stale.
- **Not shortened:** the letter's and the charter's narrator lines, since
  each says something the staging does not show. I also left the plea's "I'll
  be waiting here" alone, though the parent walks back out after it. That is
  a wording question, not a line the staging shows, so the owner may want to
  look at it. No tutorial tip was touched.

## Tests

From `apps/pmd-online/`:

- The throwaway walker (beside the catalog, deleted, not committed) re-measured
  every scene. Every count matches the audit except the Long Walk (12, was 15)
  and the re-asks (2, was 3).
- The stage-audit specs of the seventeen, with the floor executor's and
  `hub-story-moments.spec.ts`: 14 files, 320 tests, green.
- `pnpm run lint`: exit 0 (142 warnings, none in a file this change touched).
- `pnpm run typecheck`: exit 0.
- `pnpm run test:dir src/app/features/dev-tools/lib/story-script`: 13 passed.
- `pnpm run validate:story-keys`: 7441 story keys validated (the warnings are
  es and ja rows the packs never had).
- `pnpm run i18n:state -- --check`: reconciled, exit 0.
- `pnpm run test`: 1566 files, 28610 passed, 17 skipped.
- `pnpm run lint:spelling`: run after this note was written.
- No e2e: a fleet job cannot run Playwright.
