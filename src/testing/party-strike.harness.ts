import type { CombatSheet } from '../app/features/multiplayer/lib/protocol';
import { createEntityStats } from '../app/features/dungeon/lib/turn-system/entity-stats-factory';
import type { DungeonEntity, EntityStatus, TurnEngineContext } from '../app/features/dungeon/lib/turn-system/entity-types';
import type { StatusType } from '../app/shared/types/status';
import type { GridPosition } from '../app/shared/types/grid';
import {
    logLine,
    type LogLine,
    type LogParams,
} from '../app/shared/lib/log-line/log-line';
import {
    RemotePeerEntity,
    applyCombatSheet,
} from '../app/features/dungeon/lib/turn-system/remote-peer-entity';
import { StatusEngine } from '../app/features/dungeon/lib/turn-system/status-engine';

/**
 * A floor host's world for `resolvePartyStrike` specs (doc 55 §4.3): one
 * teammate's mirror facing a row of enemies, and a host context shaped like
 * `TurnEngine`'s where it matters — its status and wake hooks log through
 * `this.addMessage`, exactly as the engine's do, so a spec can prove those
 * lines are captured rather than printed on the host's own log.
 */

export const PEER_ID = 'bbb-peer';
export const FLOOR_SEED = 0x5eed;

/** The teammate's body: a Lv 12 Pikachu with a two-move link. */
export const SHEET: CombatSheet = {
    species: 'Pikachu',
    level: 12,
    hp: 34,
    maxHp: 34,
    // Pikachu's own four at level 12 (`createEntityStats`), as `combatSheetOf`
    // always sends them: the damage calc reads these (owner 2026-12-07).
    atk: 20,
    def: 16,
    spAtk: 18,
    spDef: 18,
    speed: 28,
    ability: 'Static',
    statuses: [],
    statStages: {},
    gender: 'M',
    travelSpeed: 1,
    moves: ['Thunder Shock', 'Quick Attack', 'Double Kick', 'Take Down'],
    moveLinks: [true, false, false],
};

export interface PartyStrikeWorld {
    ctx: TurnEngineContext;
    mirror: RemotePeerEntity;
    enemies: DungeonEntity[];
    /** Every line the HOST's own log received. A peer resolution adds none. */
    hostLog: LogLine[];
}

export function makeEnemy(
    id: string,
    speciesName: string,
    position: GridPosition,
    level = 10,
): DungeonEntity {
    return {
        id,
        speciesName,
        pokemonId: '0000',
        position,
        direction: 'left',
        stats: createEntityStats(speciesName, level),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

/**
 * The mirror at (2, 2) facing right, a Rattata beside it and a Pidgey
 * behind that, with `sheet` already folded on (`applyCombatSheet`).
 */
export function partyStrikeWorld(sheet: CombatSheet = SHEET, runCap?: number): PartyStrikeWorld {
    const mirror = new RemotePeerEntity(PEER_ID, 'Pikachu', 5, { x: 2, y: 2 });
    mirror.direction = 'right';
    applyCombatSheet(mirror, sheet, runCap);
    const enemies = [
        makeEnemy('enemy-0', 'Rattata', { x: 3, y: 2 }),
        makeEnemy('enemy-1', 'Pidgey', { x: 4, y: 2 }),
    ];
    const everyone = (): DungeonEntity[] => [mirror, ...enemies];
    const statusEngine = new StatusEngine();
    // The team veils look for a holder's teammates among these, as the
    // engine's own `getFloorBodies` (a party member's mirror included).
    const floorBodies = (): DungeonEntity[] => everyone().filter(e => e.stats.hp > 0);
    statusEngine.getFloorBodies = floorBodies;
    const hostLog: LogLine[] = [];

    const ctx = {
        getEntityAt: (pos: GridPosition) =>
            everyone().find(e => e.stats.hp > 0 && e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player' as const,
        removeEntity: () => undefined,
        getEntitiesById: (id: string) => everyone().find(e => e.id === id),
        getAllEnemies: () => enemies.filter(e => e.stats.hp > 0),
        getFloorBodies: floorBodies,
        addMessage(key: string | LogLine, params?: LogParams): void {
            hostLog.push(typeof key === 'string' ? logLine(key, params) : key);
        },
        applyStatusToEntity(
            this: TurnEngineContext,
            target: DungeonEntity,
            status: StatusType,
            source?: DungeonEntity,
            data?: EntityStatus['data'],
        ): boolean {
            return statusEngine.apply(target, status, (k, p) => this.addMessage(k, p), source, data);
        },
        // The engine's read (`TurnEngine.movePpFraction`): a mirror's PP is
        // what its owner's sheet said.
        movePpFraction: (entity: DungeonEntity, moveName: string) =>
            entity === mirror ? mirror.movePpFraction(moveName) : undefined,
        notifyEntityDamaged(this: TurnEngineContext, target: DungeonEntity, moveType?: string): void {
            statusEngine.onDamaged(target, (k, p) => this.addMessage(k, p), moveType);
        },
    } satisfies TurnEngineContext;

    return { ctx, mirror, enemies, hostLog };
}
