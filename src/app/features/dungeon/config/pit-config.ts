import { PIT_BOSS_INTERVAL } from '@singularity/pmd-contracts';
import { MAX_LEVEL } from '../../../shared/types/pokemon';
import { DUNGEON_REGISTRY } from './dungeon-registry';
import type { DungeonDef } from './dungeon-registry';

/**
 * The Pit of N Trials — endless mode (hub-selectable). Every
 * PIT_SEGMENT_FLOORS floors the pit cycles to the next registry dungeon
 * (tileset + spawn table + weather), in dex-boss order, wrapping forever.
 * Every PIT_BOSS_INTERVAL floors is a boss arena holding the SHINY
 * legendary of the segment it lands in — the mode's prize.
 *
 * Everyone enters as a level-5 copy of their pokemon: in-run leveling
 * works normally but NOTHING about the party persists (see the pit gates
 * in dungeon.scene.ts — persistLeader/quicksave/recruits/rescue are off).
 * Items are real: the bag goes in and comes out like any other run.
 */
export const PIT_ID = 'the-pit';
export const PIT_SEGMENT_FLOORS = 5;
/**
 * Owned by the contracts, because the server's unlock audit checks a Pit
 * prize's floor against it — one number, so the arenas and the check agree.
 */
export { PIT_BOSS_INTERVAL };
export const PIT_ENTRY_LEVEL = 5;
export const PIT_NAME = `Pit of ${DUNGEON_REGISTRY.length} Trials`;

/** The registry dungeon skinning a given pit floor (1-based). */
export function pitSegmentDef(floor: number): DungeonDef {
    const segment = Math.floor((Math.max(1, floor) - 1) / PIT_SEGMENT_FLOORS);
    return DUNGEON_REGISTRY[segment % DUNGEON_REGISTRY.length];
}

/**
 * Enemy level by pit depth. Entrants are level 5; the cubic XP curve lets
 * them outpace this ramp early and converge near it deep down. Tunable.
 */
export function pitEnemyLevel(floor: number): number {
    return Math.min(MAX_LEVEL, 2 + Math.round(floor * 0.8));
}

/** Pit "dungeon level" (map size growth, AI budget, penalty scaling). */
export function pitDungeonLevel(floor: number): number {
    return Math.min(MAX_LEVEL, 3 + Math.floor(floor * 0.75));
}

/** Boss arenas land exactly on interval multiples (50, 100, …). */
export function isPitBossFloor(floor: number): boolean {
    return floor > 0 && floor % PIT_BOSS_INTERVAL === 0;
}
