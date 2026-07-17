# 17 — Weather & backdrop overlays (bg/) + status icons (icon/)

**Status: NOT IMPLEMENTED — designed 2026-07-17, assets already on the CDN.**
This doc exists so the work isn't forgotten; nothing in the game loads the
`bg/` or `icon/` CDN prefixes yet (confirmed by the asset-usage audit,
`~/pokemon-assets/pipeline/bin/audit-usage.py`).

## Why

The M5 weather engine is fully mechanical but invisible: `WeatherType`
(`'sunny' | 'rain' | 'sandstorm' | 'hail' | 'fog'`, `dungeon-turn.store.ts:16`)
ticks turns, modifies damage, and expires — with zero visual feedback. The
PMDO weather/backdrop overlays are uploaded and waiting at
`https://assets.tahatime.com/bg/<Name>.<frames>.png`.

## Assets available (25, all on CDN under `bg/`)

Filename format `<Name>.<frameCount>.png` — frame count 1 = static image,
>1 = animation frames (verify stacking axis against PMDO at implementation
time; source: `PMDODump/RawAsset/BG/`).

| Weather / effect | Asset candidates |
|---|---|
| fog | `Fog.1`, `Fog_2.1`, `Haze.1` |
| sandstorm | `Sandstorm.1` |
| hail | `Blizzard.1`, `Snow.16` (16-frame animation) |
| sunny | `Dawn.1`, `Sky.1`, `Heat_Wave.1` |
| rain | **no bg asset** — use the `Rain` particle sheet or a tint + particle combo |
| room moves (future) | `Magic_Room.1`, `Trick_Room.1`, `Wonder_Room.1`, `Inverse.11`, `Distortion.11`, `Psychic.11` |
| move backdrops (future) | `Leaf_Storm.1`, `Petal_Blizzard.1`, `Silver_Wind.1`, `Ominous_Wind.1`, `Cosmic_Power.1` |
| scene dressing (future) | `Clouds_Overhead.1`, `Cloudy_Sky.1`, `Pre_Battle.4`, `Refresh.1`, `White.1` |

## Design

New `BgOverlayLoaderService` in `src/app/shared/lib/dungeon/`, modeled on
`particle/particle-loader.service.ts` (same lazy-load + cache pattern, URLs
via `AssetService.getAssetUrl('bg/<key>.png')`).

- Rendered as a Phaser `TileSprite` (or full-screen `Image` for non-tiling
  art) on a dedicated depth layer ABOVE tiles/entities, BELOW the HUD.
- `setAlpha(0.3–0.6)` + blend mode per overlay (`SCREEN` for light effects
  like Haze/Silver_Wind, `MULTIPLY`/`NORMAL` for Fog/Sandstorm) — tune per
  asset, keep a per-overlay config map in the service.
- Slow `tilePositionX/Y` drift per frame for fog/sand movement; multi-frame
  assets (`Snow.16`, `Pre_Battle.4`, `.11` sets) get a frame-cycling timer.
- Hook: `dungeon.scene.ts` reacts to the turn store's weather signal —
  weather set → fade overlay in (~500ms tween); weather expires
  (`tickWeather` → null) → fade out. Floor transitions clear overlays.
- Multiplayer: weather is already host-replicated state; the overlay is pure
  presentation, no protocol changes.

## Status icons (`icon/`, 109 files, uploaded 2026-07-16, also unused)

`icon/<Name>_<Color>.None.png` — arrows, status glyphs (Burn/Sleep/Confuse/
Freeze/Yawn), Exclaim/Question bubbles, Shield/Sword/Skull/X markers.
Natural first uses:
- status-condition badge above afflicted Pokémon (turn-system statuses
  already exist — doc 07); e.g. `Burn.None`, `Sleep.None`, `Confuse.None`
- stat-stage change popups (`Arrow_Up_Red`, `Arrow_Down_Blue`, …)
- AI/aggro indicators (`Exclaim_*`, `Question_*`)

Same loader pattern; icons are tiny static PNGs, can be bulk-preloaded in the
dungeon scene's `preload`.

## Definition of done

- Fog/sandstorm/hail/sunny weather visibly overlays the dungeon within one
  turn of `setWeather`, fades on expiry, survives floor transition resets.
- Rain has a visual (particle-based) even without a bg asset.
- Status badges render for at least burn/sleep/confuse/freeze.
- e2e: status suite asserts overlay/badge visibility via `__pmdTestApi`.
