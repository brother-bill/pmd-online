import { PROMPT_LIFT_PX, type MapPoint, type MapRect } from '../../../../core/scenes/district-kit/district-map';
import { interactableKey } from '../../../../core/scenes/district-kit/district-interactables';
import type { DistrictInteractable } from '../../../../core/scenes/district-kit/district-interactables';
import { SOUTH_DESCRIPTOR } from './landing-stations';

/**
 * The lantern wall on the Landing (doc 92 §2.1), up from the night of the
 * first festival (`LANTERN_WALL_BEAT`, A2-4b) for good. Walking up and
 * pressing `[E]` opens the wall's panel (`LANTERN_DIALOG`, `mode: 'wall'`),
 * where every lantern is read as text and the player writes theirs once a
 * game day.
 *
 * **Where.** The west shore, at the water's edge, on the free grass between
 * the hedge and the Wingull who watches the tide (the owner's decision,
 * 2026-12-27): over the pond the festival's own lanterns go out on. It stood
 * in the square before. `landing-lantern-wall-reach.spec.ts` holds the shore,
 * the pier, the paths and every prompt open with it there.
 *
 * What is drawn is `landing-lantern-wall-looks.ts`; how it is lit,
 * `landing-lantern-wall-art.ts`; when it stands,
 * `landing-lantern-wall-stand.ts`.
 *
 * Phaser-free: the reach spec reads it.
 */

/** The wall's feet line, centered: map px. The sea starts on row 432. */
export const LANTERN_WALL_POINT: MapPoint = { x: 126, y: 428 };

/** Its interactable key: a landmark, so the prompt names it. */
export const LANTERN_WALL_KEY = interactableKey('poi', SOUTH_DESCRIPTOR.key, 'lantern-wall');
/** The walk-up prompt's label. */
export const LANTERN_WALL_LABEL_KEY = 'story.lanterns.wall.prompt';
/**
 * What `[E]` narrates when the panel cannot open (the interactable runner's
 * own path, the debug hooks'): the Landing opens the panel instead.
 */
export const LANTERN_WALL_LINES = ['story.lanterns.wall.look'] as const;

/**
 * Its foot: the walker bumps into it rather than through it. Only as deep as
 * the stone, so there is still a way between it and the bare plinth behind.
 */
export function lanternWallFootprint(): MapRect {
    return { x: LANTERN_WALL_POINT.x - 22, y: LANTERN_WALL_POINT.y - 4, w: 44, h: 4 };
}

/** Where the prompt hangs from: the wall, a little over its foot, on the side the path comes from. */
export function lanternWallPromptPoint(): MapPoint {
    return { x: LANTERN_WALL_POINT.x + 8, y: LANTERN_WALL_POINT.y - 14 };
}

/**
 * The wall as the interactable the scene registers, for a wall `width` by
 * `height` map px. Its `[E]` is the scene's (`LandingScene.interactWith`). Its
 * label hangs clear over the top, and a click or a tap anywhere on it is a
 * click on it.
 */
export function lanternWallInteractable(width: number, height: number): DistrictInteractable {
    const point = lanternWallPromptPoint();
    const { x, y } = LANTERN_WALL_POINT;
    return {
        key: LANTERN_WALL_KEY,
        x: point.x,
        y: point.y,
        labelLiftPx: Math.max(PROMPT_LIFT_PX.target, height - (y - point.y)),
        clickBox: { left: x - width / 2, right: x + width / 2, top: y - height, bottom: y },
        label: { key: LANTERN_WALL_LABEL_KEY },
        response: { kind: 'talk', lines: LANTERN_WALL_LINES, faceSpeaker: false },
    };
}
