# Damage numbers and move animations in the Colosseum (2026-10-30)

Owner, 2026-10-30: "seeing the damage numbers bigger floating over pokemon
who get hit would be nice, right now its hard to see how much damage is being
done … not seeing move animations for some pokemon like articuno's powder
snow. the screen is shaking and pokemon on my team are getting hit but not
seeing damage numbers."

## What was wrong

Reproduced in the e2e build (`ng build --configuration e2e`) with a
Playwright probe driving `__pmdTestApi.colosseumExhibition`: ladder row 2,
card seed 5 (Swinub and Piloswine casting Powder Snow on nine Red fighters),
and the Finale of seed 24 (Articuno's Powder Snow, 60 bodies), in 2D and 3D.

1. **Powder Snow drew nothing where it hit.** Every `special` move is an
   area one (around-1, around-2 or room range). `emitMoveVfx` played its
   particle "once at attacker position" **once per target**: nine targets
   meant nine copies stacked on the caster's own tile, and none on the bodies
   it hit. The Hurt pose and the hit blink still played on the targets (and,
   in 3D before #1201, the blink swung the action camera, which was the
   "screen shaking"). The fix is in shared code (`combat-vfx.ts`), so the
   dungeon's area moves get it too. The cast now plays once on the attacker,
   and the move's particle plays on every body it reached.
2. **The numbers were there, but tiny.** They were 7 world px held to the
   general 14 CSS px canvas floor, with a 2px outline, fading from their
   first frame. Over a blinking, moving body that read as nothing (see
   `before-2d.png`). The number now has its own 24 CSS px floor and a heavy
   outline with a drop shadow. It pops in small, overshoots and settles, is
   fully opaque for 60% of its life, then floats up and fades. A crit draws
   1.3× bigger, and reduced motion gives it no pop and no drift. One look,
   shared by the dungeon and the Colosseum (`damage-number.ts`).
3. **Hits that never got a number.** Two rules hid them:
   - **Big bouts.** In a bout of 20+ bodies the presenter silently DROPPED
     every non-crit hit under 5% of max HP, though its config said those
     merge. In the Finale of seed 24 that was 9 of Powder Snow's 45 hits.
   - **The Low degrade tier.** It showed only KOs and crits, the player's
     own team included.

   A second hit on a body within 250 ms now adds to its live number
   (`numberMergeMs`) instead of being dropped. Medium keeps every number, and
   Low keeps the player's side plus crits and KOs.

## Audit: every move the Colosseum roster can use

The roster is the shipped bank (`public/colosseum/bank.v432e5dc1.json`):
387 species and 292 distinct moves. Each move was run through `getPMDMove`
and its particle resolved against the live particle manifest
(`assets.tahatime.com/particle/manifest.json`, 665 sheets) by the loader's
own rules. Each species' default sprite variant was read for the swing
`resolveAttackAnim` would pick for each of its moves.

| Check | Result |
|---|---|
| A move with no particle and no type fallback (truly invisible) | none |
| Area (`special`) moves showing only on the caster | **18, fixed**: Bug Buzz, Chatter, Discharge, Earth Power, Earthquake, Explosion, Lava Plume, Luster Purge, Magnitude, Muddy Water, Night Shade, Ominous Wind, Powder Snow, Rock Slide, Self-Destruct, Silver Wind, Thunderbolt, Water Spout |
| Moves with no sheet of their own (the type burst stands in) | 3: Facade and Flail (`Hit_Neutral`); Thunder Shock (its `Lightning` beam fallback, as authored) |
| A species with no `Attack` (the swing's last fallback) or no `Hurt` | none of 387 |
| A move whose resolved swing the species cannot play | none |

Animation types across the 292 moves: 137 melee, 72 projectile, 58 status,
18 special, 7 beam.

## Screenshots

Row 2, seed 5, at 1×: Red's nine just after a Powder Snow lands (the 3D
pair is a turn apart).

| | Before | After |
|---|---|---|
| 2D | ![before 2D](before-2d.png) | ![after 2D](after-2d.png) |
| 3D (the default view) | ![before 3D](before-3d.png) | ![after 3D](after-3d.png) |

The dungeon shares the number. Tiny Woods B1F at the base zoom: a number
over the leader through the scene's own `showDamageNumber`
(`__pmdTestApi.popLeaderDamageNumber`):
![dungeon](after-dungeon.png)

## Follow-up, 2026-11-01: a notch smaller

Owner: "the dungeon damage numbers are so big now (maybe because of font
scaling stuff), which is fine. but its ok if it was a little smaller in the
dungeon, and in colosseum. just not as hard to see as before. (the colosseum
was the main reason i wanted to make the numbers bigger, not actual dungeon
crawling)."

What decides the size on screen is the raster, not the floor alone: a world
label's glyph box is a whole multiple of 16 device px (`worldTextRaster`), so
on a DPR 1 screen a number can only be 16, 32 or 48 CSS px, on DPR 2 a
multiple of 8, on DPR 3 of 5.3. The 30 October change raised both the world
size (7 → 11 px) and the floor (14 → 24 CSS px). On a desktop the floor was
not what made the dungeon's number big: 11 world px at the dungeon's zoom 5
is 55 CSS px at 1080p, drawn at 48, with no floor involved. Lowering the floor
alone to 18 would have drawn exactly what 24 draws on every DPR 1 and DPR 2
screen at the default text size.

So the world size goes back to 7 and the floor to 18 (`DAMAGE_NUMBER`), with
the 30 October look (heavy outline, drop shadow, pop, hold) kept. Drawn glyph
box in CSS px, at the default text size, from `screenTextSize` (pinned by
`damage-number.spec.ts`):

| screen | scene | before 10-30 (7/14) | 10-30 (11/24) | now (7/18) |
|---|---|---|---|---|
| 1920×1080, DPR 1 | dungeon, base zoom | 32 | 48 | **32** |
| 1920×1080, DPR 1 | Colosseum, zoom 3 / 2 | 16 | 32 | **32** |
| 1280×720, DPR 1 | dungeon, base zoom | 16 | 32 | **32** |
| 1280×720, DPR 1 | Colosseum | 16 | 32 | **32** |
| 2560×1440, DPR 1 | dungeon, base zoom | 48 | 80 | **48** |
| 2560×1440, DPR 1 | Colosseum, zoom 3 | 32 | 48 | **32** |
| 1440×900, DPR 2 | dungeon, base zoom | 32 | 48 | **32** |
| 1440×900, DPR 2 | Colosseum | 16 | 24 | **24** |
| iPhone 13 Pro, DPR 3 | both | 16 | 26.7 | **21.3** |

The dungeon is one raster step smaller on every screen. The Colosseum keeps
its 30 October size on a 1080p or DPR 2 desktop, because the only smaller
step there is the 16 CSS px the owner could not read, and is one step smaller
on a 1440p screen and on a phone. The crit scale (1.3×) is unchanged. The
screenshots above are the 30 October record; the owner verifies the feel in
game once this ships.
