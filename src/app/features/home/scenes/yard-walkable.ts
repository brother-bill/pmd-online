import { WALKER_BODY_DY } from '../../../shared/class/walker-body';
import { CELL_PX } from '../../../shared/lib/home-draw/furniture-draw';
import { stageGround } from '../../../shared/lib/cutscene-stage/stage-ground';
import type { GroundCollider, GroundPoint } from '../../../shared/lib/cutscene-stage/stage-ground';
import type { MapPoint } from '../../../core/scenes/district-kit/district-map';

/** A yard grid cell. Off the grid is allowed: the ground round a yard is walked on too. */
export interface YardCell {
    readonly x: number;
    readonly y: number;
}

export interface YardWalkInput {
    /** The yard grid's top-left on the plot (`yardOrigin`). */
    readonly origin: MapPoint;
    /** Everything the walker collides with: the map's obstacles and the plot's prop boxes (house, standing pieces). */
    readonly colliders: readonly GroundCollider[];
    /** The map's size in px; its edges are walls. */
    readonly width: number;
    readonly height: number;
    /** Where the walker's sprite stands now: a cell counts only on ground joined to it. */
    readonly home: GroundPoint;
}

/**
 * Which of `cells` a walker can stand on with its feet box on the cell's
 * centre, on ground joined to where it stands now (`stageGround`'s
 * `standable`, the cutscene router's own test: the walker's 16×16 feet box
 * with 2px to spare a side, so a cell it calls walkable has room round it).
 *
 * For `__pmdTestApi.plotYardWalkable` (#4606): the e2e proves the ring round
 * a 2×2 yard piece is open against the colliders the live scene built,
 * where `terrain-station-reach.spec.ts` proves it against the map fixture.
 */
export function yardCellsWalkable(cells: readonly YardCell[], input: YardWalkInput): boolean[] {
    const ground = stageGround({
        width: input.width,
        height: input.height,
        colliders: input.colliders,
        home: input.home,
    });
    return cells.map(cell =>
        ground.standable({
            x: input.origin.x + (cell.x + 0.5) * CELL_PX,
            // A sprite position: the feet box's centre is `WALKER_BODY_DY` below it.
            y: input.origin.y + (cell.y + 0.5) * CELL_PX - WALKER_BODY_DY,
        }),
    );
}
