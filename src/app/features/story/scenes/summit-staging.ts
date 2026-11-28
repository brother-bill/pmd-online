/**
 * Where Team Alakazam's last two sit on the summit of Vast Ice Mountain, on
 * the `sky-of-wells` painting (painting px, each body's middle on the light
 * cloud bank in the middle of the frame, clear of the story box). Owner R18:
 * the summit's two scenes show Alakazam instead of narrating him, so both
 * stage him on the same marks:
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
 * Points are typed in place, not as `story-staging.ts`'s `BackdropPoint`:
 * the Keeper scenes import this file, and that import would close a type
 * cycle through `story-staging.ts`.
 */
export const SUMMIT_STAGING = {
    alakazam: { x: 134, y: 122 },
    tyranitar: { x: 156, y: 122 },
    walkOff: { x: 360, y: 124 },
} as const satisfies Record<string, { x: number; y: number }>;
