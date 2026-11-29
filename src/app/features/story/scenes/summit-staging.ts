/**
 * The summit of Vast Ice Mountain, where Team Alakazam's last two sit: the
 * painting both summit scenes draw (`SUMMIT_BACKDROP`) and the marks they
 * stage the pair on (painting px, each body's middle on the painting's snow,
 * clear of the story box). Owner R18: the summit's two scenes show Alakazam
 * instead of narrating him, so both stage him on the same marks:
 *
 * - A3-7d, Kyurem's Keeper scene (`keeper-scenes.act3.ts`): its narrated
 *   summit and its last line, as cameos;
 * - A3-7e, the map (`act3-north-cutscenes.ts`, `playMap`): the whole scene,
 *   where the gray takes him from the feet up.
 *
 * Alakazam sits in the snow holding the mountain; Tyranitar stands at his
 * right shoulder, turned to him. `walkOff` is where Tyranitar walks home to,
 * off the right of the frame (not checked: it is where he leaves to).
 * `story-backdrop-anchors.spec.ts` holds the two marks to the painting.
 *
 * **The painting is a stand-in** (owner playtest 2026-11-29: the summit
 * "doesnt seem like a snowfield or a mountain, i just see floating
 * buildings"). Until then both scenes drew `sky-of-wells`, Movement 6's
 * gray sky of upside-down wells: clouds, wells hanging in them, and no
 * ground. The summit has no painting of its own yet (`SUMMIT_ART_BRIEF`), so
 * both draw the Observatory's snowfield under its mountain, the one snowy
 * painting there is, graded gray and snowed on by the map's blizzard. The
 * marks are on its open snow between the third tent and the fire.
 *
 * Points are typed in place, not as `story-staging.ts`'s `BackdropPoint`:
 * the Keeper scenes import this file, and that import would close a type
 * cycle through `story-staging.ts`.
 */
export const SUMMIT_STAGING = {
    alakazam: { x: 160, y: 124 },
    tyranitar: { x: 184, y: 123 },
    walkOff: { x: 360, y: 124 },
} as const satisfies Record<string, { x: number; y: number }>;

/**
 * The painting the summit's scenes draw (a `STORY_BACKDROPS` name, typed in
 * place for the cycle above; `story-backdrops.spec.ts` holds it to the
 * table). The swap, once `SUMMIT_ART_BRIEF.file` is on the CDN: add its row
 * to `STORY_BACKDROPS`, its PNG and allowlist row under
 * `docs/reference/story-backdrops/`, name it here, and re-check the marks
 * with `story-backdrop-anchors.spec.ts` (a `FLOOR` row for its snow).
 */
export const SUMMIT_BACKDROP = 'observatory' as const;

/**
 * ART BRIEF (not made yet: no PixelLab in the job that staged the summit;
 * the Observatory stands in, `SUMMIT_BACKDROP`). One painting, in the story
 * set's style and size, like the others in `STORY_BACKDROPS`:
 *
 * - `feature/story/vast-ice-summit.png`, 320×180, RGBA PNG, flat palette,
 *   one-pixel dark outlines on the near forms, no dithering noise, no text.
 * - Side view, the camera at standing height on the summit. The ground is a
 *   wide flat snow ledge across the lower half (rows 112 to 180, the whole
 *   width), so the marks (x 150 to 200, rows 118 to 130) stand on snow; its
 *   front edge drops away at the bottom right toward `walkOff`.
 * - Behind it, lower peaks falling away into a gray-white sea of cloud, and
 *   a heavy overcast sky graded from slate (#5d6677) at the top to pale gray
 *   (#c9d0da) at the horizon: no sun, no pink, no stars. A few dark rocks
 *   break the snow at the ledge's sides (never inside x 130 to 220).
 * - Palette: snow #f1fbfe / #e4f6fd / #a6cae4 (the Observatory's own, so the
 *   two read as one mountain), rock #3b3f4a / #5a5f6c, cloud #9aa3b1.
 * - References: `observatory.png` (the same mountain from its camp: palette,
 *   outline weight, snow shapes) and `door-of-dusk.png` (a summit's flat top
 *   over a sea of cloud: the composition). Nothing clipped at the frame's
 *   edges, no seam where layers meet, no figures, no buildings.
 * - Falling snow and wind are NOT painted in: the scene draws them
 *   (`SummitBlizzard`), so the painting stays still under them.
 */
export const SUMMIT_ART_BRIEF = {
    shipped: false,
    file: 'feature/story/vast-ice-summit.png',
    size: { w: 320, h: 180 },
    references: ['feature/story/observatory.png', 'feature/story/door-of-dusk.png'],
} as const;
