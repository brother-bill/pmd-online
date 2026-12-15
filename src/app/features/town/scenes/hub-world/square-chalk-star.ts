import type Phaser from 'phaser';
import type { MapPoint } from '../../../../core/scenes/district-kit/district-map';
import { DISTRICT_DEPTHS } from '../../../../core/scenes/district-kit/district-plumbing';
import { interactableKey } from '../../../../core/scenes/district-kit/district-interactables';
import type { DistrictInteractable } from '../../../../core/scenes/district-kit/district-interactables';
import { HUB_DESCRIPTOR } from './square-stations';

/**
 * The chalk star on the crossroads stone (doc 71 §10, A4-7e): "The
 * crossroads stone, where Jirachi slept, has a small star drawn on it in
 * chalk. Nobody says who drew it." Nothing here wakes Jirachi (doc 68 §4).
 *
 * It is drawn where Jirachi slept through its Week (`SquareLayout.jirachiStone`,
 * which every layout defines), and Jirachi is off the stone once the Week
 * ends (`jirachi-week.ts`), so the spot is free long before this shows.
 *
 * Drawn in code, no art asset and no animation: a small five-point star in
 * chalk white with Phaser Graphics, on the ground under every body. What it
 * means is also said in words, by the walk-up line (WCAG 1.1.1): its `[E]`
 * narrates two lines with no face, like the square's other landmarks
 * (`poiInteractable`). Scenery with a prompt: no state, nothing on the wire.
 */

/** The gate every A4-7e piece uses: the epilogue campaign's completion beat (`act4-epilogue.campaign.ts`). */
export const CHALK_STAR_BEAT = 'act4.epilogue.complete';

/** Its interactable key: a landmark, so the prompt names it and narration answers. */
export const CHALK_STAR_KEY = interactableKey('poi', HUB_DESCRIPTOR.key, 'chalk-star');
/** The walk-up prompt's label. */
export const CHALK_STAR_LABEL_KEY = 'story.square.poi.chalk-star.name';
/** What `[E]` narrates, one line per look, in order. */
export const CHALK_STAR_LINES = ['story.square.poi.chalk-star.1', 'story.square.poi.chalk-star.2'] as const;

/**
 * How it is drawn, in world px: a star small enough to sit on the stone,
 * chalk white, a thin outline over a faint fill the way chalk rubs off.
 */
export const CHALK_STAR_LOOK = {
    outerRadius: 5,
    innerRadius: 2,
    color: 0xf3f0e6,
    lineAlpha: 0.9,
    fillAlpha: 0.3,
    lineWidth: 1,
} as const;

/**
 * Paint on the stone: over the painting and its patches' band, under the
 * ground's shadow and lamp-light bands (`DISTRICT_LIGHTING_DEPTHS`, 4 and 5),
 * so it shades with the stone, and under every prop and body.
 */
export const CHALK_STAR_DEPTH = DISTRICT_DEPTHS.patch;

/** Is the star drawn? From the end of Act 4's epilogue on. */
export function chalkStarShown(beats: Pick<ReadonlySet<string>, 'has'>): boolean {
    return beats.has(CHALK_STAR_BEAT);
}

/**
 * The star's ten corners around (0,0), outer and inner in turn, starting at
 * the top point and going clockwise.
 */
export function chalkStarPoints(
    outerRadius: number = CHALK_STAR_LOOK.outerRadius,
    innerRadius: number = CHALK_STAR_LOOK.innerRadius,
): MapPoint[] {
    const points: MapPoint[] = [];
    for (let i = 0; i < 10; i++) {
        const radius = i % 2 === 0 ? outerRadius : innerRadius;
        const angle = -Math.PI / 2 + (i * Math.PI) / 5;
        points.push({ x: Math.cos(angle) * radius, y: Math.sin(angle) * radius });
    }
    return points;
}

/** The star as the interactable the scene registers: narration, no face, no body to turn. */
export function chalkStarInteractable(point: MapPoint): DistrictInteractable {
    return {
        key: CHALK_STAR_KEY,
        x: point.x,
        y: point.y,
        label: { key: CHALK_STAR_LABEL_KEY },
        response: { kind: 'talk', lines: CHALK_STAR_LINES, faceSpeaker: false },
    };
}

/** Draw the star at `point`. The caller owns the object and destroys it. */
export function mountChalkStar(scene: Phaser.Scene, point: MapPoint): Phaser.GameObjects.Graphics {
    const look = CHALK_STAR_LOOK;
    const [first, ...rest] = chalkStarPoints();
    const star = scene.add.graphics({ x: point.x, y: point.y });
    star.fillStyle(look.color, look.fillAlpha).lineStyle(look.lineWidth, look.color, look.lineAlpha);
    star.beginPath().moveTo(first.x, first.y);
    for (const corner of rest) star.lineTo(corner.x, corner.y);
    star.closePath().fillPath().strokePath();
    return star.setDepth(CHALK_STAR_DEPTH);
}
