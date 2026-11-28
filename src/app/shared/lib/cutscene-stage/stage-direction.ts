import type { Direction8 } from '../../types/grid';

/**
 * A world-pixel position on the cutscene stage.
 *
 * Scripts should NOT hardcode these: each scene exposes named waypoints
 * resolved from live map data (hub stations/Tiled object layers, dungeon
 * grid tiles). When the map's structure changes, the waypoints move with
 * it and every script keeps working — that's the answer to "what happens
 * to authored walk targets when a new shop opens in the middle of the
 * hub."
 *
 * Anchoring is not enough on its own, though: an offset from an anchored
 * point (`gate.x - 40`) can still land in a wall, and the straight line
 * between two good points can still cross one (owner report 2026-11-06,
 * Team Alakazam through the square's buildings). On a stage with ground
 * (`StageGround`, every outdoor map's story stage) a walker's spots and
 * walks keep to it; see `StageFooting`.
 */
export interface StagePoint {
    x: number;
    y: number;
}

/** The eight-way facing for a step of (`dx`, `dy`), world px (a lean under ~24° is straight). */
export function stageDirection(dx: number, dy: number): Direction8 {
    const sx = Math.abs(dx) > Math.abs(dy) * 0.45 ? Math.sign(dx) : 0;
    const sy = Math.abs(dy) > Math.abs(dx) * 0.45 ? Math.sign(dy) : 0;
    if (sy < 0) return sx < 0 ? 'up-left' : sx > 0 ? 'up-right' : 'up';
    if (sy > 0) return sx < 0 ? 'down-left' : sx > 0 ? 'down-right' : 'down';
    return sx < 0 ? 'left' : 'right';
}
