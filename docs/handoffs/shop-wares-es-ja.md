# Sudowoodo's wares lines in Spanish and Japanese

`public/i18n/es.json` and `ja.json` now carry `story.shop.wares.weekday.*`
(seven days), `season.*` (seven seasons, each with `{{until}}`),
`season_name.*` (seven), `next_stock` (`{{time}}`) and `seasonal_row`
(`{{season}}`). They sit under `story.shop.wares`, after `workshop`, in the
same order as en.json. `pnpm run i18n:state` recorded the 23 keys for each
locale (46 records in `i18n/translation-state.json`).

## Behavior (decided)

- Spanish says "género" for wares, as the stall's refresh lines already do
  ("Género del lunes", "Ya llegó el género de Halloween, hasta el {{until}}").
  `{{until}}` is Intl's `es` short date ("31 oct"), so it reads "hasta el 31 oct".
- Japanese says しなもの, as the refresh lines do. A season line reads
  "ハロウィンの しなものが あるよ（{{until}}まで）". `{{until}}` is "10月31日".
  The next stock line is "つぎの しいれ: {{time}}". It does not use いれかえ,
  which is the paid refresh's word.
- The rest of `story.shop.wares` (`closed`, `closed_state.*`, `changed`,
  `refused`) was not in this brief and still falls back to English in es/ja.

## Checks

`i18n:state -- --check`, `validate:story-keys`, `test:dir src/app/i18n-keys.spec.ts`
and the Kecleon shop dialog's specs all pass.
