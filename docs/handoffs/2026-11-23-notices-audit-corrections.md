# NOTICE and THIRD_PARTY_NOTICES.md: the audit's corrections (§5, action 14)

Docs, plus one generator script and the spec that keeps it honest. Nothing
in the game changes except what the Credits screen shows (it renders the
notices through `credits.generated.ts`, regenerated here).

## Change

- **`NOTICE`:** the dungeon-mystery path is `src/app/shared/lib/floor-generator/`.
  New paragraphs say that `reel-sim.ts` is a port of FriendSlop, which is this
  developer's own project. They also say that the workspace libraries' license
  is to be stated at publication, and that some third-party material is in the
  repository and the GPL grant does not cover it. The British spelling of "license" is now American.
- **The PMDO row** now carries Audino's 2026-10-14 reply (PMDODump issue 560),
  as `docs/asset-attribution.md` records it. PMDO's own graphics may be reused,
  with credit, in non-commercial work. Map graphics and setpieces are CC BY-NC
  (no version given), the custom sprites and portraits are CC BY-NC through
  SpriteCollab, and SilverDeoxys563's pieces rest on prior permission (no CC
  license is claimed for them). The caveat stays for game rips. Two rows depend
  on it. The district paintings follow it. In the menu sounds, cursor and
  border row, the reply covers the graphics, and no license is established for
  the sound effects, since the reply covers graphics only.
- **"In this repository":** the opening no longer says the art is not here. A
  new section, "Third-party material in this repository", lists what is: the
  EoS renders and contact sheet, the zone-painting captures, the house-redraw
  reference PNGs, PixelLab's OpenAPI JSON, the two `docs/design/assets`
  screenshots, the game captures under `docs/` (it absorbs the old
  "Screenshots under docs/" row), the Psyduck favicon set and the Twitch
  Glitch mark. The EoS section's "pending operator publication" sentence now
  says that the renders are committed.
- **The facts-only question is marked open.** The guides row now says that the
  IQ-skill effect lines are text, not facts. A new row lists the 62 effect
  strings in `pmd-iq-data.generated.ts` as the guide author's words, not
  covered by the GPL. That row and the move-descriptions row both say that a
  rewrite is an open question. Nothing claims the text has been rewritten.
- **The FriendSlop row** is under "Code included in this repository".
- **Workspace libraries:** the six `@singularity/*` packages are named
  (pmd-capture as e2e-only). They are not on npm, and where and under which
  license they are published "is to be stated at publication". No license is
  invented.
- **Versions:** the libraries table has a Version column, which
  `pnpm run generate:notice-versions` (`scripts/generate-notice-versions.ts`)
  writes from the installed packages, and pnpm installs what the lockfile pins.
  A cell holds the major, or `0.minor` for a 0.x package. Trystero went from
  0.25 to 0.26 and Phaser from 4.2.1 to 4 (the rule). The Angular row now names
  CDK, Aria and the service worker. The licenses' read date is now correct: the
  first pass on 2026-10-12, PixelLab on 2026-10-13, PMDO's reply on
  2026-10-14, and the later rows undated.
- **Specs** (`notice-packages.spec.ts`): a Version cell that drifts from the
  install fails, with the fix in the message. Each path that the in-repository
  section names must exist, so removing a file (actions 2 to 5) forces its row
  to be updated. Unit cases cover `noticeVersion`, `noticeVersionCell` and
  `withNoticeVersions`. `dependencyBoundary` now also returns each declared
  package's installed versions.

## Behavior (decided)

- Versions are read from the installed `package.json` files rather than by
  parsing `pnpm-lock.yaml`. With a frozen install they are the same answer.
  This also works in a checkout without the superproject's lockfile, and it
  needs no YAML parser.
- A cell is major-precision, not exact, so the spec fails when the license is
  worth reading again (a major bump) and not on every Renovate patch.
- The FriendSlop wording ("another project by this game's own developer")
  rests on the owner's "our FriendSlop fishing" (doc 44) and the audit's
  "the owner's other project". If FriendSlop's copyright is not wholly the
  owner's, that paragraph in `NOTICE` and the row need to change.
- The Twitch row says Twitch's brand guidelines govern the mark's use. It
  does not claim the button has been checked against them.
- The in-repository section gives no file counts, so it cannot go stale on a
  count. The spec only checks that each named path still exists.

## Open

- The rows for the favicon, the `docs/` images and the PixelLab JSON go when
  actions 2 to 5 remove those files, and the new spec fails until they do.
- The IQ effect strings and move descriptions remain the open text question
  (action 13).

## Verification

`pnpm run typecheck`, `pnpm run lint` (plus `eslint --no-cache` over the
credits module and its scripts) and `pnpm run lint:spelling` pass. The full
`pnpm run test` passes: 1639 files and 29,197 tests, with 17 skipped. After a
final wording edit to the PMDO row, `generate:credits` was re-run, and
`test:dir` passes over the credits module and the Credits dialog (51 tests).
`generate:notice-versions -- --check` passes. No e2e spec was touched.
