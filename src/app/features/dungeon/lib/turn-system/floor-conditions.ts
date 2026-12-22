import type { TypeName } from '@pkmn/data';
import { BALANCE } from '../../../../shared/config/balance.config';
import { logLine, type LogLine } from '../../../../shared/lib/log-line/log-line';
import type { StatusType } from '../../../../shared/types/status';
import type { PMDTerrain } from '../../../../shared/lib/pokemon-data/pmd-types';
import { DASH_REACH, ROOM_FOES_REACH, type MoveReach } from '../../../../shared/lib/pokemon-data/move-rules/range';
import {
    EXPANDING_FORCE_MOVE,
    GRASSY_GLIDE_MOVE,
    GRASSY_HALVED_MOVES,
    TERRAIN_PULSE_MOVE,
    TERRAIN_PULSE_TYPES,
    TERRAIN_TYPES,
    TERRAINS,
    type FloorConditionType,
} from './floor-condition-type';
import { abilitiesNeutralized, type NeutralizingGasCloud } from './held-abilities';
import { hasLiveType } from './live-types';

/**
 * The slice of a body these rules read. Structural rather than
 * `DungeonEntity` so this file stays a leaf of the import graph.
 */
interface FloorBody {
    stats: { types: readonly string[]; hp?: number; ability?: string | null; secondAbility?: string | null };
    statuses?: readonly { type: StatusType }[];
    neutralizingGas?: NeutralizingGasCloud;
}

const holds = (body: FloorBody, type: StatusType) => body.statuses?.some(s => s.type === type) === true;

/** The sleep family a terrain keeps off (status-engine's SLEEP_STATUSES, and Yawn). */
const DROWSY: readonly StatusType[] = ['sleep', 'napping', 'nightmare', 'yawn'];

/**
 * What the floor conditions do (dungeon moves 2/2, `FLOOR_CONDITION_MOVES`):
 * the rules, as pure reads of the list the store keeps
 * (`DungeonTurnStore.floorConditions`), so the resolver, the status gate and
 * natural recovery all ask the same questions. Weather's twin
 * (`weather-rules.ts`): where a condition and a sky both touch a number, the
 * sky has already been applied by the damage calc and this is a factor on
 * top.
 */

/**
 * Does this body fly or float, by its own nature? A Flying type right now
 * (`liveTypes`: not one roosting, or Soaked to pure Water), a Levitate
 * holder, or a Magnet Rise floater. Levitate under Gastro Acid, or beside
 * another body's Neutralizing Gas (`abilitiesNeutralized`), is no Levitate.
 * No floor condition is read: `isGrounded` adds Gravity and Grounded on top,
 * and the status engine refuses Grounded (Smack Down) on a body this says no
 * to, since there is nothing to knock down.
 */
export function isAloft(entity: FloorBody): boolean {
    if (hasLiveType(entity, 'Flying')) return true;
    const levitates = entity.stats.ability === 'Levitate' || entity.stats.secondAbility === 'Levitate';
    if (levitates && !holds(entity, 'gastroAcid') && !abilitiesNeutralized(entity)) return true;
    return holds(entity, 'magnetRise');
}

/**
 * Is this Pokémon on the ground? Not a Flying type, not Levitate, not
 * floating on Magnet Rise (`isAloft`) — unless Gravity is on the floor,
 * which grounds every one of them (EoS), or Smack Down left it Grounded
 * (doc 83 §3.11), which grounds that one.
 */
export function isGrounded(entity: FloorBody, conditions: readonly FloorConditionType[]): boolean {
    if (conditions.includes('gravity')) return true;
    if (holds(entity, 'grounded')) return true;
    return !isAloft(entity);
}

/** The terrain on the floor, if any: there is at most one. */
export function activeTerrain(conditions: readonly FloorConditionType[]): PMDTerrain | null {
    return conditions.find((condition): condition is PMDTerrain => TERRAINS.has(condition)) ?? null;
}

/**
 * The type the floor gives a move. Terrain Pulse takes the terrain's type
 * under a grounded user (main series, `TERRAIN_PULSE_TYPES`); then Ion
 * Deluge (Super Mystery Dungeon) makes a Normal move Electric while it
 * lasts. Returns the type to resolve with, or undefined for no change.
 */
export function floorMoveType(
    moveType: string | undefined,
    conditions: readonly FloorConditionType[],
    moveName?: string,
    attacker?: FloorBody,
): TypeName | undefined {
    const pulse = moveName === TERRAIN_PULSE_MOVE && attacker ? terrainPulseType(conditions, attacker) : undefined;
    const type = pulse ?? moveType;
    if (type === 'Normal' && conditions.includes('ionDeluge')) return 'Electric';
    return pulse;
}

/** Terrain Pulse's type under this user on this floor, or undefined off a terrain or off the ground. */
function terrainPulseType(conditions: readonly FloorConditionType[], attacker: FloorBody): TypeName | undefined {
    const terrain = activeTerrain(conditions);
    if (!terrain || !isGrounded(attacker, conditions)) return undefined;
    return TERRAIN_PULSE_TYPES[terrain] as TypeName | undefined;
}

/**
 * The reach the floor gives a move, or undefined for its own row (doc 83
 * §3.13, "Behavior (decided)"). Two moves change with a terrain, both under
 * a grounded user, as in the main series (neither is in a Mystery Dungeon
 * game):
 *
 * - **Expanding Force on Psychic Terrain** hits every foe: §4.3's foes in
 *   the user's room (`ROOM_FOES_REACH`), the reach Explorers of Sky gave
 *   the main series' other spread special moves (Heat Wave, Blizzard).
 * - **Grassy Glide on Grassy Terrain** takes +1 priority, which §4.2 makes
 *   the dash (`DASH_REACH`, two tiles).
 *
 * Every reader of a move's range on a live floor asks this first (the
 * strike, the AI, the prediction, the HUD), so they agree. No wire change:
 * each client lays the floor conditions itself.
 */
export function floorMoveReach(
    moveName: string,
    attacker: FloorBody,
    conditions: readonly FloorConditionType[],
): MoveReach | undefined {
    if (moveName !== EXPANDING_FORCE_MOVE && moveName !== GRASSY_GLIDE_MOVE) return undefined;
    const terrain = activeTerrain(conditions);
    if (!terrain || !isGrounded(attacker, conditions)) return undefined;
    if (moveName === EXPANDING_FORCE_MOVE && terrain === 'psychicTerrain') return ROOM_FOES_REACH;
    if (moveName === GRASSY_GLIDE_MOVE && terrain === 'grassyTerrain') return DASH_REACH;
    return undefined;
}

/**
 * The factor the floor puts on one landed move's damage: Mud Sport and
 * Water Sport halve Electric and Fire (EoS); a terrain powers up a GROUNDED
 * attacker's move of its type by half (Super), and Terrain Pulse and
 * Expanding Force by their own factors; Misty Terrain halves a Dragon
 * move into a grounded target, and Grassy Terrain halves Earthquake,
 * Bulldoze and Magnitude into one. Exactly 1 when nothing applies, so a
 * floor without conditions resolves byte-identically.
 */
export function floorConditionDamageScale(
    conditions: readonly FloorConditionType[],
    moveType: string | undefined,
    moveName: string,
    attacker: FloorBody,
    target: FloorBody,
): number {
    if (conditions.length === 0) return 1;
    let scale = 1;
    if (moveType === 'Electric' && conditions.includes('mudSport')) scale *= BALANCE.floorSportDamageScale;
    if (moveType === 'Fire' && conditions.includes('waterSport')) scale *= BALANCE.floorSportDamageScale;
    const terrain = activeTerrain(conditions);
    if (terrain) {
        const grounded = isGrounded(attacker, conditions);
        if (moveType && TERRAIN_TYPES[terrain] === moveType && grounded) {
            scale *= BALANCE.terrainBoostScale;
        }
        // Main series, neither in a Mystery Dungeon game: Terrain Pulse
        // doubles on any terrain, Expanding Force is half again as strong
        // on Psychic Terrain, both under a grounded user.
        if (moveName === TERRAIN_PULSE_MOVE && grounded) scale *= BALANCE.terrainPulseScale;
        if (moveName === EXPANDING_FORCE_MOVE && terrain === 'psychicTerrain' && grounded) {
            scale *= BALANCE.expandingForceScale;
        }
        if (terrain === 'mistyTerrain' && moveType === 'Dragon' && isGrounded(target, conditions)) {
            scale *= BALANCE.terrainWeakenScale;
        }
        if (terrain === 'grassyTerrain' && GRASSY_HALVED_MOVES.has(moveName) && isGrounded(target, conditions)) {
            scale *= BALANCE.terrainWeakenScale;
        }
    }
    return scale;
}

/**
 * Does the terrain keep this status off this Pokémon? Electric Terrain keeps
 * the grounded awake (every sleep, and the drowsiness before one); Misty
 * Terrain keeps every major status off them (Super Mystery Dungeon).
 */
export function terrainBlocksStatus(
    entity: FloorBody,
    status: StatusType,
    /** `STATUS_META[status].major`, from the caller. */
    major: boolean,
    conditions: readonly FloorConditionType[],
): boolean {
    const terrain = activeTerrain(conditions);
    if (terrain !== 'electricTerrain' && terrain !== 'mistyTerrain') return false;
    if (!isGrounded(entity, conditions)) return false;
    if (terrain === 'electricTerrain') return DROWSY.includes(status);
    return major;
}

/** Grassy Terrain's factor on a teammate's natural recovery (Super). */
export function floorRegenScale(entity: FloorBody, conditions: readonly FloorConditionType[]): number {
    return activeTerrain(conditions) === 'grassyTerrain' && isGrounded(entity, conditions)
        ? BALANCE.grassyTerrainRegenScale
        : 1;
}

/** Wonder Room (Super): Defense and Sp. Def trade places for every Pokémon. */
export function wonderRoomActive(conditions: readonly FloorConditionType[]): boolean {
    return conditions.includes('wonderRoom');
}

/** Magic Room (Gates to Infinity): no item is used, eaten or thrown. */
export function magicRoomActive(conditions: readonly FloorConditionType[]): boolean {
    return conditions.includes('magicRoom');
}

/** Each condition's name, as the nested line `dungeon.log.weather.condition.*` reads. */
const CONDITION_NAME_KEYS: Readonly<Record<FloorConditionType, string>> = {
    mudSport: 'dungeon.log.weather.condition.name.mudSport',
    waterSport: 'dungeon.log.weather.condition.name.waterSport',
    gravity: 'dungeon.log.weather.condition.name.gravity',
    magicRoom: 'dungeon.log.weather.condition.name.magicRoom',
    wonderRoom: 'dungeon.log.weather.condition.name.wonderRoom',
    electricTerrain: 'dungeon.log.weather.condition.name.electricTerrain',
    grassyTerrain: 'dungeon.log.weather.condition.name.grassyTerrain',
    mistyTerrain: 'dungeon.log.weather.condition.name.mistyTerrain',
    psychicTerrain: 'dungeon.log.weather.condition.name.psychicTerrain',
    ionDeluge: 'dungeon.log.weather.condition.name.ionDeluge',
};

/** A floor condition's translated name, for a log line's `condition`. */
export function floorConditionLabel(type: FloorConditionType): LogLine {
    return logLine(CONDITION_NAME_KEYS[type]);
}
