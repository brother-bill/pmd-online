# pmd-online: the dome's and the hut's fallback surfaces in the woven 3D room (#4727)

Part of #4727. The dome and hut sheets (`Floor_Home_Dome.None` and the other
three) are not on the CDN, so their rooms draw the still fallbacks in
`HOME_STYLES`, which T2 (#4730) now weaves. This ticket captured both rooms
bare, judged them, and re-picked the two floors that failed.

## What changed

| File | Change |
|---|---|
| `src/app/shell/test-api/test-api.service.ts` | `__pmdTestApi.setHomeHouse(id)`, beside `setHomeTier`: writes `pmdHome.house`, re-reads it through `HomeTerrainService.load()` and answers with the picked house. It refuses an id not in `HOUSES` rather than letting `sanitizeHouseId` turn it into the plain house in silence. It is on the same object as the rest of `__pmdTestApi`, so it has the same gate |
| **new** `src/app/shell/test-api/home-house-hook.spec.ts` | The write, the re-read, the answer and the refusal |
| `scripts/capture-home-3d-surfaces.cjs` | `--styles`: stands in `getHouse('dome')` at tier 2 and `getHouse('hut')` at tier 3, checks `plotBase().house` (the plot stands its structure a moment after entry, so it waits for it), empties the main room, and shoots it with no swatch as `<style>-<label>.jpg`. `--try <style>:<wall>/<floor>` also shoots that room wearing those swatches. `openRoom` is now `openRoomIn({ tier, house, bag })`, and the swatch mode is unchanged |
| `src/app/shared/config/home/home-style.config.ts` | Dome floor `BuriedRelic2` → `MtSteel2`, hut floor `NorthwindField` → `MtSteel1`. Walls unchanged. The header comment and `HOME_STYLES`' doc now say how the dome and hut tiles were judged, and why each floor failed |
| `src/app/shared/config/home/home-style.config.spec.ts` | Every style's fallback is a `SWATCH_FIT` atlas at variant '0' and is not graded `unsuited` for that surface. The dome and hut pairs are pinned to the judged ones |
| **new** `docs/art/home-surfaces/styles/` | `dome-before/after.jpg`, `hut-before/after.jpg`, `dome-candidates.jpg`, `hut-candidates.jpg`, `capture.json` and a README with the verdicts |
| `scripts/README.md` | The new modes |

## Behavior (decided)

- **The art bar, as I applied it.** I could not read #4727 itself (`gh`
  does not resolve it from this checkout). I took the bar from T2's handoff
  (`home-3d-surface-weave.md`): no tile grid shows, the surfaces flow, and
  each surface reads as its structure's material ("a stone dome, logs and a
  warm floor in a tree", from this ticket).
- **Both walls pass and are kept.** Buried Relic Vault's pale sandstone
  brick reads as the dome's stone, and Pitfall Valley's cut log ends read as
  the hut.
- **Dome floor: Mt. Steel Depths.** The vault's floor scatters square
  grates, one to a cell, which draws the grid back and reads as a dungeon.
  Buried Relic's floor was the runner-up: it matches the wall but its crack
  accents also land one to a cell. Mt. Steel Depths' gray fieldstone flows,
  and it suits the dome's cool ambient and gray trim.
- **Hut floor: Mt. Steel.** Northwind Field is gray cobbles with flowers
  growing out of them. Of 14 warm candidates, most grow plants or crystals
  indoors or crack once a cell. Temporal Tower and Pitfall Valley were left
  out because they are the house's and the tent's own floors, so the
  structures stay distinct. Mt. Steel's honey packed earth is calm and warm.
- **Candidates were judged with swatches in the real structure's room.**
  The weave draws an atlas swatch exactly as it draws the same tileset as a
  style's fallback, and the room keeps the structure's ambient and trim. The
  "after" shots, taken from a rebuilt bundle with no swatch, match the trial
  shots.
- The 2D room draws the same fallbacks (their `_7` tile), so it changes too.
  I did not capture it.
- The art ledger (`homeStyleSheetRows`) still lists the four sheet keys as
  absent, as before.

## Verification

- `pnpm run test:dir src/app/shared/config/home`: 5 files, 54 tests passed.
- `pnpm run test:dir src/app/shell/test-api`: 20 files, 122 tests passed.
- `pnpm run typecheck`: passed (all five projects).
- `pnpm run lint`: eslint 0 errors. The spelling guard's three hits
  (the British spelling of "gray") were fixed, and `pnpm run lint:spelling` was run again after this
  note.
- `pnpm run test` (full unit suite): 1654 of 1654 files passed (29,340 tests,
  17 skipped), exit 0.
- Captures: e2e bundle from `node ../../scripts/fleet-e2e-bundle.mjs
  pmd-online`, served on 127.0.0.1:4374, live CDN, built again after the
  config change for the "after" shots. No e2e spec was added or run.
