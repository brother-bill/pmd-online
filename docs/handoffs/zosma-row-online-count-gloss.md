# Zosma row: "23 online", the shared online town gloss, no "What is Zosma?"

Owner playtest 2026-11-22, Play Together dialog. Code:
`src/app/features/restaurant/ui/dialog/zosma-row/`.

## What changed

- The head count is no longer a bare `0/50`. The live line reads
  "23 online · of 50" (or "You're in · 2 online · of 50" once joined). The
  number is in `--pmd-info`. It is muted at 0, and at the cap the number
  and a "Full" tag replace "of 50" in `--pmd-warn`. The full-world overflow
  row reads "Chertan 4 online · of 50" the same way.
- A screen reader hears one phrase instead of the drawn parts:
  "23 players online, 50 at most" (plural via `Intl.PluralRules`), or
  "50 players online, the town is full". The drawn parts are
  `aria-hidden`, and the phrase is a global `.sr-only` span inside the same
  polite live region.
- A head line "Zosma (shared online town)" sits at the top of the row: the
  world's name in gold, the gloss a step quieter.
- The "What is Zosma?" disclosure is gone: the template, its
  `LibDisclosureDirective` import and styles, the `story.zosma.row.about.*`
  strings (en/es/ja), the two unit tests and the e2e step that opened it.
  Also removed: `story.zosma.row.count` and `story.zosma.row.in`. New
  keys: `gloss`, `you-are-in`, `online`, `capacity`, `full-tag`,
  `online-aria.one|other` and `online-aria-full`, all translated into es
  and ja.

## Behavior (decided)

- Accent `--pmd-info` (the token's doc names "a count"), muted
  `rgba(255,255,255,0.72)` at 0, `--pmd-warn` at the cap. The cap stays
  visible as "of 50" in the quieter color, because a player deciding to
  join wants to know how much room is left.
- The gloss is a head line above the status, not part of each status
  string, so every face (sign in, update, unavailable, full) carries it.
  Those faces still name the world in their own sentence.
- The tone is a pure helper, `worldCountTone` in `zosma-row-view.ts`,
  with its own spec.
- Angular drops whitespace-only text between elements, so the spaces
  between the parts are `&ngsp;` entities.
- `pnpm run i18n:state` also recorded 23 untranslated
  `story.shop.wares.*` keys that #1704 had left out of the manifest. Without
  them `--check` fails.

## Verification

- `pnpm run test:dir src/app/features/restaurant/ui/dialog/zosma-row`:
  27 passed. The same directory under the AOT `ng test --include` also
  passed, which checks the template types.
- `test:dir` on `features/multiplayer/ui/dialog` (134), `i18n-keys.spec.ts`
  (28) and `shared/lib/population` (14): all passed.
- `pnpm run lint`, `pnpm run typecheck` and `pnpm run validate:story-keys`
  all passed.
- Not run: the full `pnpm run test` suite, and Playwright, which a fleet
  job cannot run (`zosma-party.spec.ts`'s first test was edited to
  assert the gloss and that no `details` is left). Nothing was checked on
  screen. The operator should look at Play Together at 2560x1440 and
  390x844 with Zosma at 0, at some players, and at the cap.
