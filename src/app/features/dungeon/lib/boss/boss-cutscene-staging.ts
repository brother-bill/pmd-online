/**
 * Where a boss scene stands its cast (doc 03 §1): the tiles the scene and
 * the boss-floor framing audit (`boss-scene-framing.spec.ts`) both read, so
 * the audit stages exactly what a player sees.
 *
 * Pure grid geometry — no RNG, no peers — so every client derives the same
 * tiles from the arena alone.
 */

import type { GridPosition } from '../../../../shared/types/grid';
import type { BossArena } from './boss-arena-builder';

/**
 * The arena tile the boss cutscene walks the party up to — midway between
 * the spawn row and the boss row. Slot 0 of the formation.
 */
export function bossCutsceneCenter(arena: BossArena): GridPosition {
    return {
        x: arena.playerSpawn.x,
        y: Math.floor((arena.playerSpawn.y + arena.bossSpawns[0].y) / 2),
    };
}

/** The tile the lone (cutscene) boss stands on: the boss row, above the walk-in. */
export function bossCutsceneTile(arena: BossArena): GridPosition {
    return { x: arena.playerSpawn.x, y: arena.bossSpawns[0].y };
}

/** Flank slots fanning out behind the center, four per row. */
export function bossCutsceneFlanks(center: GridPosition, count: number): GridPosition[] {
    const offsets = [-1, 1, -2, 2];
    return Array.from({ length: count }, (_, i) => ({
        x: center.x + offsets[i % offsets.length],
        y: center.y + 1 + Math.floor(i / offsets.length),
    }));
}
