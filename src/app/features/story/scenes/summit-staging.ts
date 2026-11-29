/**
 * The summit of Vast Ice Mountain, where Team Alakazam's last two sit: the
 * painting both summit scenes draw (`SUMMIT_BACKDROP`) and the marks they
 * stage the pair on (painting px, each body's middle on the painting's snow,
 * as clear of the story box as the snow allows). Owner R18: the summit's
 * two scenes show Alakazam instead of narrating him, so both stage him on
 * the same marks:
 *
 * - A3-7d, Kyurem's Keeper scene (`keeper-scenes.act3.ts`): its narrated
 *   summit and its last line, as cameos;
 * - A3-7e, the map (`act3-north-cutscenes.ts`, `playMap`): the whole scene,
 *   where the gray takes him from the feet up.
 *
 * Alakazam sits in the snow holding the mountain; Tyranitar stands at his
 * right shoulder, turned to him. `walkOff` is where Tyranitar walks home to,
 * off the right of the frame and a little down the ledge toward the camera
 * (not checked: it is where he leaves to).
 * `story-backdrop-anchors.spec.ts` holds the two marks to the painting.
 *
 * **The painting** is `vast-ice-summit` (owner-picked, 2026-11-29): a snow
 * ledge over a sea of cloud under far peaks, dark rock on the right (x 180
 * to 320, down to row 124) and small rocks at the left edge (x 0 to
 * 72, down to row 137). The ledge's snow starts at row 125 to 131 between
 * them and at row 133 to 140 further left. The marks stand on that snow
 * between the rocks: each mark is the frame's middle, and these two
 * sprites' feet are 4 to 7 px below it, so both stand with their feet on
 * row 136 or 137, and neither sprite's frame reaches a rock.
 *
 * They stand as high on the snow as the rocks allow, not lower, because
 * of the story box. Measured in the e2e build on 2026-11-29, its top sits
 * at painting row 129 for a one-line box at 1280x720 and 1920x1080, row 117
 * for this scene's three-line opening, and row 136 at 2560x1440. Every row
 * lower puts more of the pair behind it.
 *
 * Until the CDN serves the painting, the Observatory's snowfield stands in
 * (`STORY_BACKDROP_STAND_INS`), on the same marks: both land on its snow
 * too, in front of its third tent.
 *
 * Before 2026-11-29 the summit drew `sky-of-wells` (owner playtest: "doesnt
 * seem like a snowfield or a mountain, i just see floating buildings"), then
 * the Observatory alone for a day.
 *
 * Points are typed in place, not as `story-staging.ts`'s `BackdropPoint`:
 * the Keeper scenes import this file, and that import would close a type
 * cycle through `story-staging.ts`.
 */
export const SUMMIT_STAGING = {
    alakazam: { x: 138, y: 132 },
    tyranitar: { x: 161, y: 130 },
    walkOff: { x: 360, y: 134 },
} as const satisfies Record<string, { x: number; y: number }>;

/**
 * The painting the summit's scenes draw (a `STORY_BACKDROPS` name, typed in
 * place for the cycle above; `story-backdrops.spec.ts` holds it to the
 * table, and its stand-in to `observatory`).
 */
export const SUMMIT_BACKDROP = 'vast-ice-summit' as const;
