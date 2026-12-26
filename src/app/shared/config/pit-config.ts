import { PIT_BOSS_INTERVAL, PIT_ORDER_FIXED, mulberry32, pitDungeonOn, type PitRunOrder } from '@singularity/pmd-contracts';
import { mixSeed } from '../lib/util/rng';
import { MAX_LEVEL } from '../types/pokemon';
import { BALANCE } from './balance.config';
import { DUNGEON_REGISTRY, dungeonLevel, dungeonName, getDungeonById, rescaleFloorBand } from './dungeon-registry';
import type { DungeonDef, DungeonNameTranslate } from './dungeon-registry';

/**
 * The Pit of N Trials — endless mode (hub-selectable). Every
 * PIT_SEGMENT_FLOORS floors the pit cycles to the next registry dungeon
 * (tileset + spawn table + weather), wrapping forever: in dex-boss order, or
 * in the order of the day the run began on (doc 106, `pitFloorDef`).
 * Every PIT_BOSS_INTERVAL floors is a boss arena holding the SHINY
 * legendary of the segment it lands in — the mode's prize.
 *
 * Everyone enters as a level-5 copy of their pokemon: in-run leveling
 * works normally but NOTHING about the party persists (see the pit gates
 * in dungeon.scene.ts — persistLeader/rescue are off, and so is wild
 * recruiting but for a shiny, which goes to storage: `pitShinyJoinLevel`).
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

/**
 * The registry dungeon a pit floor (1-based) wears in the main quest's order.
 * A run's own floors are `pitFloorDef`'s; this is for what stays on the old
 * order whatever the run's is, as a shiny's level does (`pitShinyJoinLevel`).
 */
export function pitSegmentDef(floor: number): DungeonDef {
    const segment = Math.floor((Math.max(1, floor) - 1) / PIT_SEGMENT_FLOORS);
    return DUNGEON_REGISTRY[segment % DUNGEON_REGISTRY.length];
}

/**
 * The registry dungeon pit floor `floor` wears on a run of `order` (doc 106
 * §5). An order this build cannot lay is refused before a run starts on it
 * (`pitOrderKnown`), so the main quest's here is only a floor to stand on.
 */
export function pitFloorDef(floor: number, order: PitRunOrder): DungeonDef {
    if ((order.pitRule ?? PIT_ORDER_FIXED) === PIT_ORDER_FIXED) return pitSegmentDef(floor);
    const dungeonId = pitDungeonOn(order, Math.max(1, floor));
    return (dungeonId === null ? undefined : getDungeonById(dungeonId)) ?? pitSegmentDef(floor);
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
 *
 * `slot` is where the floor stands among the floors the bands are laid onto:
 * the whole segment by default (a seeded run's reading, always), or a Pit
 * segment's fighting floors when one of its floors is a rest floor
 * (`pitSegmentSlot`).
 */
export function pitFloorInBand(
    floor: number,
    band: readonly [number, number] | undefined,
    dungeonFloors: number,
    slot: PitSegmentSlot = { at: pitSegmentFloor(floor), of: PIT_SEGMENT_FLOORS },
): boolean {
    if (!band) return true;
    const [from, to] = rescaleFloorBand(band, dungeonFloors, slot.of);
    return slot.at >= from && slot.at <= to;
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

/**
 * The level a wild shiny met on `floor` joins at (owner, 2026-12-25; doc 03
 * §3): that of the dungeon the floor wears in the main quest's order, on
 * every run (doc 106 §6), and never over the level it was met at. The Pit's ramp climbs far faster than the dungeons it borrows (floor
 * 98's wilds are level 80, in a dungeon of about level 21), so joining as met
 * would make the Pit a shortcut to strong recruits.
 */
export function pitShinyJoinLevel(floor: number, metLevel: number): number {
    return Math.min(metLevel, dungeonLevel(pitSegmentDef(floor).index));
}

/** Boss arenas land exactly on interval multiples (50, 100, …). */
export function isPitBossFloor(floor: number): boolean {
    return floor > 0 && floor % PIT_BOSS_INTERVAL === 0;
}

/** Where the Pit's mini bosses are and whether there are any (`BALANCE.pitMiniBoss`). */
export interface PitMiniBossRule {
    enabled: boolean;
    intervalFloors: number;
}

/**
 * Whether Pit floor `floor` is a mini boss's arena (doc 103 §2.1): every
 * multiple of `intervalFloors` that is not a trial, however deep.
 */
export function isPitMiniBossFloor(floor: number, rule: PitMiniBossRule = BALANCE.pitMiniBoss): boolean {
    return rule.enabled && floor > 0 && floor % rule.intervalFloors === 0 && !isPitBossFloor(floor);
}

/** The level of the mini boss on `floor`: the floor's enemies plus `BALANCE.pitMiniBoss.levelBonus`, never past `MAX_LEVEL`. */
export function pitMiniBossLevel(floor: number): number {
    return Math.min(MAX_LEVEL, pitEnemyLevel(floor) + BALANCE.pitMiniBoss.levelBonus);
}

/** A floor with a boss of its own, a trial or a mini boss: never a rest floor, and no wild Pokémon on it. */
function hasPitBoss(floor: number, mini: PitMiniBossRule): boolean {
    return isPitBossFloor(floor) || isPitMiniBossFloor(floor, mini);
}

/** Where the Pit's rest floors are and whether there are any (`BALANCE.pitRest`). */
export interface PitRestRule {
    enabled: boolean;
    minGapFloors: number;
    maxGapFloors: number;
    /** How many times over the next fighting floor is stocked (`pitFoeScale`). */
    foesAfterRest: number;
}

/** The rest floors' own stream off the run seed, so no other roll of the run moves. */
const REST_FLOOR_SALT = 0x4e57f1;

/**
 * Whether Pit floor `floor` is a rest floor (doc 97 §1): a real, numbered
 * floor with one safe room. The first is `minGapFloors` to `maxGapFloors`
 * down and each later one that far below the one before it, every floor of
 * the range as likely as the others. A trial floor (`isPitBossFloor`) is
 * never one of the choices, nor is a mini boss's (`isPitMiniBossFloor`, doc
 * 103 §5); a range that holds nothing else (a fixed interval landing on 50) is
 * skipped, and the next gap counts from that floor.
 *
 * Pure in the run's seed and the floor number. Both are in the quicksave and
 * in what a teammate is sent to follow or rejoin, so every client, reload and
 * late joiner agrees with nothing sent for it.
 */
export function isPitRestFloor(
    runSeed: number,
    floor: number,
    rule: PitRestRule = BALANCE.pitRest,
    mini: PitMiniBossRule = BALANCE.pitMiniBoss,
): boolean {
    return pitRestFloorsTo(runSeed, floor, rule, mini).at(-1) === floor;
}

/**
 * Which stretch of `every` floors `floor` is in: 0 for 1 to 100, 1 for 101 to
 * 200, without end. Each stretch but the first has one restock floor, so two
 * floors of one stretch are one restock.
 */
export function pitRestockStretch(floor: number, every: number = BALANCE.pitRest.restockEveryFloors): number {
    return Math.floor((floor - 1) / every);
}

/**
 * Whether Pit floor `floor` is where a player refills from storage (doc 104
 * §6): the first rest floor after every `every`th floor, however deep. With
 * the shipped gaps that is 1 to 24 floors after the hundred. Pure in the seed
 * and the floor, like `isPitRestFloor`, so everybody agrees with nothing sent.
 */
export function isPitRestockFloor(
    runSeed: number,
    floor: number,
    every: number = BALANCE.pitRest.restockEveryFloors,
    rule: PitRestRule = BALANCE.pitRest,
    mini: PitMiniBossRule = BALANCE.pitMiniBoss,
): boolean {
    const stretch = pitRestockStretch(floor, every);
    if (stretch < 1) return false;
    const rests = pitRestFloorsTo(runSeed, floor, rule, mini);
    return rests.at(-1) === floor && pitRestockStretch(rests.at(-2) ?? 0, every) < stretch;
}

/** Every rest floor of a run from the top down to `floor`, `floor` included. */
function pitRestFloorsTo(runSeed: number, floor: number, rule: PitRestRule, mini: PitMiniBossRule): number[] {
    const rests: number[] = [];
    if (!rule.enabled) return rests;
    const minGap = Math.max(1, Math.floor(rule.minGapFloors));
    const maxGap = Math.max(minGap, Math.floor(rule.maxGapFloors));
    const draw = mulberry32(mixSeed(runSeed, REST_FLOOR_SALT));
    let last = 0;
    while (last + minGap <= floor) {
        const choices: number[] = [];
        for (let at = last + minGap; at <= last + maxGap; at++) {
            if (!hasPitBoss(at, mini)) choices.push(at);
        }
        if (choices.length === 0) {
            last += maxGap;
            continue;
        }
        last = choices[Math.floor(draw() * choices.length)];
        if (last <= floor) rests.push(last);
    }
    return rests;
}

/**
 * How many times over a Pit floor is stocked with wild Pokémon:
 * `foesAfterRest` on the first fighting floor below a rest floor, 1 on every
 * other. A rest floor is a floor of depth with no fight on it, so its foes
 * wait on the next one; without them the same teams got 3 to 5 floors deeper
 * (`pnpm sim:pit`, 2026-12-22), and the owner's rule is that rest floors must
 * not make the Pit easier. A trial or a mini boss between the two has only
 * its boss on it, so the floor below takes them.
 */
export function pitFoeScale(
    runSeed: number,
    floor: number,
    rule: PitRestRule = BALANCE.pitRest,
    mini: PitMiniBossRule = BALANCE.pitMiniBoss,
): number {
    if (hasPitBoss(floor, mini) || isPitRestFloor(runSeed, floor, rule, mini)) return 1;
    const above = hasPitBoss(floor - 1, mini) ? floor - 2 : floor - 1;
    return isPitRestFloor(runSeed, above, rule, mini) ? Math.max(1, rule.foesAfterRest) : 1;
}

/** A floor's place (1-based) among the floors its segment's spawn bands are laid onto. */
export interface PitSegmentSlot {
    at: number;
    of: number;
}

/**
 * The slot `pitFloorInBand` reads a Pit floor's spawn bands at. A segment with
 * neither a rest floor nor a mini boss's is its PIT_SEGMENT_FLOORS floors, as
 * ever. One with either lays its bands onto the floors that have wild Pokémon
 * on them, so every band still lands on one; a floor without any reads the
 * nearest fighting floor above it, which is where a mini boss comes from.
 */
export function pitSegmentSlot(
    runSeed: number,
    floor: number,
    rule: PitRestRule = BALANCE.pitRest,
    mini: PitMiniBossRule = BALANCE.pitMiniBoss,
): PitSegmentSlot {
    const at = pitSegmentFloor(floor);
    const start = Math.max(1, Math.floor(floor)) - at + 1;
    const floors = Array.from({ length: PIT_SEGMENT_FLOORS }, (_, i) => start + i);
    const quiet = floors.filter(f => isPitRestFloor(runSeed, f, rule, mini) || isPitMiniBossFloor(f, mini));
    if (quiet.length === 0) return { at, of: PIT_SEGMENT_FLOORS };
    const fighting = floors.filter(f => !quiet.includes(f) && !isPitBossFloor(f));
    if (fighting.length === 0) return { at, of: PIT_SEGMENT_FLOORS };
    return { at: Math.max(1, fighting.filter(f => f <= floor).length), of: fighting.length };
}
