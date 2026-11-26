/**
 * Click (or tap) to walk on the Stadium floor (owner 2026-11-26: "it would
 * be nice if movement controls are the same in the hub world and in the
 * cafe and dance stadium ... can't left click to move around").
 *
 * The square's click walk, not a second one: the walk is `ClickWalk`
 * (`core/scenes/district-kit/click-walk.ts`), the press test `isWalkPress`,
 * the hit test `pickClickTarget` and the path `StageGround.route`, the same
 * A* over the walker's own collision the outdoor maps use. What this file
 * adds is only what is particular to this room:
 *
 * - **Scale.** The room is a painting at zoom 1 with bodies drawn at
 *   `CLUB_WALK.scale`, so the walker's feet box is 48 px, not 16. The ground
 *   is `scaledStageGround`, the outdoor ground in this room's px divided by
 *   the scale, where the body is the outdoor box again.
 * - **The walls.** This room has no tilemap. Its walls are the Arcade world
 *   bounds (`clubWalkBounds`), so the ground's colliders are everything
 *   outside that box, plus the bar counter, the one solid inside it.
 * - **The targets.** The four walk-ups (`ClubTarget`) are points, and a
 *   click means one when it lands on what is drawn for it: the star or the
 *   talking barfly's body, the counter and its keeper, the doorway's steps.
 *   Bodies win over areas, because the barfly sits in front of the counter.
 *
 * Phaser-free, so a spec walks it over the room's real geometry.
 */
import { BALANCE } from '../../../shared/config/balance.config';
import { scaledStageGround } from '../../../shared/lib/cutscene-stage/stage-ground';
import type { GroundCollider, GroundPoint, StageGround } from '../../../shared/lib/cutscene-stage/stage-ground';
import { pickClickTarget } from '../../../core/scenes/district-kit/click-walk';
import type { ClickBox, ClickCandidate, ClickWalkTarget } from '../../../core/scenes/district-kit/click-walk';
import type { WalkBoundsRect } from './club-stage';

/** The bar counter's collider: the counter box, a little wider and taller than it is drawn. */
export function clubCounterCollider(bar: { x: number; y: number; width: number; height: number }): GroundCollider & { kind: 'rect' } {
    return { kind: 'rect', x: bar.x - 10, y: bar.y - 30, w: bar.width + 20, h: bar.height + 30 };
}

/**
 * The room as solid shapes: the stage outside the walk box (`clubWalkBounds`,
 * which Arcade's world bounds hold the body inside), and `solids` inside it.
 */
export function clubGroundColliders(
    stage: { width: number; height: number },
    bounds: WalkBoundsRect,
    solids: readonly GroundCollider[],
): GroundCollider[] {
    const right = bounds.x + bounds.width;
    const bottom = bounds.y + bounds.height;
    const walls: GroundCollider[] = [
        { kind: 'rect', x: 0, y: 0, w: stage.width, h: bounds.y },
        { kind: 'rect', x: 0, y: bottom, w: stage.width, h: Math.max(0, stage.height - bottom) },
        { kind: 'rect', x: 0, y: 0, w: bounds.x, h: stage.height },
        { kind: 'rect', x: right, y: 0, w: Math.max(0, stage.width - right), h: stage.height },
    ];
    return [...walls.filter(wall => wall.kind === 'rect' && wall.w > 0 && wall.h > 0), ...solids];
}

/** The floor a click walks over, from where the walker stands. */
export function clubGround(
    stage: { width: number; height: number },
    bounds: WalkBoundsRect,
    solids: readonly GroundCollider[],
    home: GroundPoint,
    scale: number,
): StageGround {
    return scaledStageGround(
        { width: stage.width, height: stage.height, colliders: clubGroundColliders(stage, bounds, solids), home },
        scale,
    );
}

/** One walk-up as a click sees it: its id and point, and the box drawn for it. */
export interface ClubClickCandidate {
    id: string;
    point: GroundPoint;
    box: ClickBox | null;
}

/**
 * What a click at `at` is on: a body first (`bodies`, hit on its drawn box),
 * then an area (`areas`), else null for bare floor. A bodiless candidate is
 * hit within the outdoor maps' `targetHitRadiusPx`, times this room's scale.
 */
export function pickClubClickTarget(
    at: GroundPoint,
    bodies: readonly ClubClickCandidate[],
    areas: readonly ClubClickCandidate[],
    scale: number,
): ClickWalkTarget | null {
    const radius = BALANCE.clickWalk.targetHitRadiusPx * scale;
    const asCandidates = (list: readonly ClubClickCandidate[]): ClickCandidate[] =>
        list.map(candidate => ({ key: candidate.id, point: candidate.point, box: candidate.box }));
    return pickClickTarget(at, asCandidates(bodies), radius) ?? pickClickTarget(at, asCandidates(areas), radius);
}

/**
 * May a walk that ended at `at` use the target at `point`? The room's own
 * walk-up reach (`BALANCE.walkUpPromptRadiusPx` times its scale), the same
 * test the `[E]` prompt makes: a walk that was held short of it, or whose
 * path ended a few px off, is used wherever `[E]` would be.
 */
export function clubTargetInReach(at: GroundPoint, point: GroundPoint, scale: number): boolean {
    return Math.hypot(point.x - at.x, point.y - at.y) < BALANCE.walkUpPromptRadiusPx * scale;
}
