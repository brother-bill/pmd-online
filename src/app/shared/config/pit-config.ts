import { PIT_BOSS_INTERVAL } from '@singularity/pmd-contracts';
import { MAX_LEVEL } from '../types/pokemon';
import { BALANCE } from './balance.config';
import { DUNGEON_REGISTRY, dungeonName, rescaleFloorBand } from './dungeon-registry';
import type { DungeonDef, DungeonNameTranslate } from './dungeon-registry';

/**
 * The Pit of N Trials — endless mode (hub-selectable). Every
 * PIT_SEGMENT_FLOORS floors the pit cycles to the next registry dungeon
 * (tileset + spawn table + weather), in dex-boss order, wrapping forever.
 * Every PIT_BOSS_INTERVAL floors is a boss arena holding the SHINY
 * legendary of the segment it lands in — the mode's prize.
 *
 * Everyone enters as a level-5 copy of their pokemon: in-run leveling
 * works normally but NOTHING about the party persists (see the pit gates
 * in dungeon.scene.ts — persistLeader/recruits/rescue are off).
 * Items are real: the bag goes in and comes out like any other run.
 * The RUN does persist: every floor's quicksave keeps the copies as they
 * stand (`pitParty`) with the bag, so a reload mid-Pit resumes the same
 * copies at the same levels, never fresh level-5 ones. They are the run's
 * own team whoever leads or partners in town by then, and the town's team
 * is not touched (owner 2026-12-22, `pausedPitTeam`).
 */
export const PIT_ID = 'the-pit';
export const PIT_SEGMENT_FLOORS = 5;
/**
 * Owned by the contracts, because the server's unlock audit checks a Pit
 * prize's floor against it — one number, so the arenas and the check agree.
 */
export { PIT_BOSS_INTERVAL };
export const PIT_ENTRY_LEVEL = 5;
/**
 * The Pit's name in English: the en.json row of `PIT_NAME_KEY`, and the
 * fallback when no pack is loaded. Also an identity in two places (the
 * loading card's icon, specs), so it stays a constant. A player-facing
 * reader goes through `pitName`, never this.
 */
export const PIT_NAME = `Pit of ${DUNGEON_REGISTRY.length} Trials`;
/**
 * The pack key of the Pit's name. A whole name, not a `{{count}}` sentence,
 * so it resolves through the same key-only translator as every dungeon name
 * (`DungeonNameTranslate`); `pit-config.spec.ts` holds the English row to
 * `PIT_NAME`, so a registry that grows fails there.
 */
export const PIT_NAME_KEY = 'dungeon.pit.name';

/** The Pit's name in the player's language (`dungeonName`'s rule: no row, the English). */
export function pitName(translate: DungeonNameTranslate): string {
    return dungeonName(translate, { displayName: PIT_NAME, nameKey: PIT_NAME_KEY });
}

/** The registry dungeon skinning a given pit floor (1-based). */
export function pitSegmentDef(floor: number): DungeonDef {
    const segment = Math.floor((Math.max(1, floor) - 1) / PIT_SEGMENT_FLOORS);
    return DUNGEON_REGISTRY[segment % DUNGEON_REGISTRY.length];
}

/** Which of its segment's PIT_SEGMENT_FLOORS floors a pit floor is (1-based). */
export function pitSegmentFloor(floor: number): number {
    return ((Math.max(1, Math.floor(floor)) - 1) % PIT_SEGMENT_FLOORS) + 1;
}

/**
 * Whether a spawn entry can appear on pit floor `floor`. Its `band` is in
 * the segment dungeon's OWN floors (1..`dungeonFloors`), not the Pit's, so
 * it is laid onto the segment's PIT_SEGMENT_FLOORS by `rescaleFloorBand`,
 * the rule that fits the EoS bands onto the registry's lengths: the
 * segment's first floor holds the dungeon's opening roster, its last floor
 * the deep one. Every band lands on at least one segment floor, so a
 * segment reaches its dungeon's whole table. Read against the Pit's own
 * floor number (246 and up), the bands matched only the floorless entries.
 */
export function pitFloorInBand(
    floor: number,
    band: readonly [number, number] | undefined,
    dungeonFloors: number,
): boolean {
    if (!band) return true;
    const [from, to] = rescaleFloorBand(band, dungeonFloors, PIT_SEGMENT_FLOORS);
    const at = pitSegmentFloor(floor);
    return at >= from && at <= to;
}

/**
 * Enemy level by pit depth. Entrants are level 5; the cubic XP curve lets
 * them outpace this ramp early and converge near it deep down. Tunable.
 */
export function pitEnemyLevel(floor: number): number {
    return Math.min(MAX_LEVEL, 2 + Math.round(floor * 0.8));
}

/**
 * The level of a Pit trial's boss on `floor`: the floor's enemies plus
 * `BALANCE.pitBossLevelBonus`, never past `MAX_LEVEL`. The trial's prize IS
 * that boss, so a level over the cap here joined the roster over it (a
 * level-105 shiny Giratina from floor 125, Discord 2026-12-12). A seeded
 * run's last boss reads it at its ramp floor.
 */
export function pitBossLevel(floor: number): number {
    return Math.min(MAX_LEVEL, pitEnemyLevel(floor) + BALANCE.pitBossLevelBonus);
}

/** Pit "dungeon level" (map size growth, AI budget, penalty scaling). */
export function pitDungeonLevel(floor: number): number {
    return Math.min(MAX_LEVEL, 3 + Math.floor(floor * 0.75));
}

/** Boss arenas land exactly on interval multiples (50, 100, …). */
export function isPitBossFloor(floor: number): boolean {
    return floor > 0 && floor % PIT_BOSS_INTERVAL === 0;
}
