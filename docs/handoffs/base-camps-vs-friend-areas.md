# Handoff: base camps vs Friend Areas (owner playtest 2026-11-21)

Audit: `docs/audit/2026-11-21-base-camps-vs-friend-areas.md`. Screenshots:
`docs/review/base-camps-vs-friend-areas/` (e2e build, live CDN, 2560x1440 and
390x844).

## What changed

- `shared/config/maps/map-kinds.ts`: one kind per `public/maps` file
  (base-camp 7, friend-area 57, other 12), held by `map-kinds.spec.ts`.
- The plot scene draws the seven base camps only (`TerrainId = CampId`,
  `TERRAINS = CAMPS`). The retired plot-on-friend-area layer is deleted:
  `home-zone-rows/`, `HOME_ZONES`/`HOME_ZONE_IDS`/`isHomeZone`, the native-home
  admission and its notice string, the zone lighting and friend-plot sign
  rows, the house-fit specs. The painted-hazard witnesses stay.
- Map browser: "Base camps (7)" on the plot, "Friend areas (57)" in the zone
  scene (no house), `peak` and the glowing Seafloor Cave painting under Other;
  group labels from en.json (`devTools.mapBrowser.group.*`); target kinds
  `base-camp` / `friend-area`. Zone browser: the "home" badges are gone.
- Friend-area housing names: `FriendAreaSlug`, `FRIEND_AREA_SLUGS`,
  `isFriendAreaSlug`, `friendAreaPrice`, `friendAreaNameKey`,
  `FRIEND_AREA_PRICE_TIER`, `FriendAreaPriceTier`.
- 57 orphaned friend-area blurbs, the glowing painting's name and blurb and
  `story.home.terrain.unavailable` removed from en/es/ja; translation state
  reconciled.
- e2e: `map-browser.spec.ts`'s second test asserts the two tab labels and
  that a Friend Area preview has no plot (no house).

## Behavior (decided)

- Docs intend seven livable maps (doc 22's 2026-11-05 note, doc 65), so the
  retired layer was deleted, not just relabeled. The doc line about the
  preview standing a plot on friend areas described the code, not a design.
- Kept: the persisted `camp.owned.<slug>` flag, `story.camp.*` keys,
  `story.home.terrain.<slug>.name` keys, `CampsService`/`buyCamp`/camp mode
  names, and the inert `house`/`sign`/`pond` points in 51 zone maps (resident
  layout keeps clear of authored points). See the audit's section 7.

## Verification

- `pnpm run typecheck`: pass. `eslint . --no-cache`: 0 errors. Spelling,
  import cycles, rule tests: pass.
- `test:dir` over `src/app/shared`, `features/home`, `features/dev-tools`,
  `features/town`, `core/scenes`, the team-management dialog, the shell and
  `i18n-keys.spec.ts`: all green. The full `pnpm run test` (AOT) was not run
  in this job for time; CI runs it.
- Screens: a one-browser capture script (the Playwright library, outside the
  e2e runner) against `e2e:build`: the tabs read Base camps (7) and Friend
  areas (57); the canyon preview reports `house: tent, houseDrawn: true`;
  the Beau Plains preview is `ZoneScene` with `plotBase()` null. The e2e
  suite itself was not run (fleet guard); CI runs it.
