import { EntityGrid } from '../app/features/dungeon/lib/turn-system/entity-grid';
import { TurnEngine } from '../app/features/dungeon/lib/turn-system/turn-engine';
import { createEntityStats, createKecleonStats } from '../app/features/dungeon/lib/turn-system/entity-stats-factory';
import type { DungeonEntity, EntityAction, EntityStatus } from '../app/features/dungeon/lib/turn-system/entity-types';
import type { GridPosition } from '../app/shared/types/grid';
import { pushLogKeys } from './log-text';

/**
 * A real `TurnEngine` in a shop: an ally with a foe to fight and the
 * shopkeeper standing by, for the specs of what an ally holds back
 * (`spare-shopkeeper.ts`). Two rooms, x 0–11 and x 14–25, with rock between
 * them. The caller mocks `phaser` and pins the gameplay RNG.
 */

/** A swing with no move name: the regular attack. */
export const REGULAR_SWING = 'regular attack';

/** In the ally's room, off its line of fire. */
export const KEEPER_IN_ROOM: GridPosition = { x: 5, y: 7 };
/** In the other room. */
export const KEEPER_AWAY: GridPosition = { x: 18, y: 5 };

const FOE_IN_FRONT: GridPosition = { x: 6, y: 5 };

export interface ShopkeeperBoardOptions {
    /** The ally's moves. */
    moves: string[];
    /** The ally, at (5, 5) facing right, onto the foe. */
    ally?: Partial<DungeonEntity>;
    keeperAt?: GridPosition;
    /** False: the shop has already turned on the team. */
    keeperCalm?: boolean;
    /** Where the foe stands; null for none. */
    foeAt?: GridPosition | null;
}

/** A body that stands any hit, and writes each of its swings to `swings`. */
export function shopBody(
    over: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>,
    swings: string[] = [],
): DungeonEntity {
    const stats = createEntityStats(over.speciesName, 30);
    stats.ability = 'Synchronize';
    delete stats.secondAbility;
    stats.maxHp = 900;
    stats.hp = 900;
    return {
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats,
        moves: ['Tackle'],
        statuses: [],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: (action: EntityAction) => {
            if (action.type === 'attack') swings.push(action.moveName ?? REGULAR_SWING);
            return Promise.resolve();
        },
        destroy: () => undefined,
        ...over,
    };
}

export function shopkeeperBoard(opts: ShopkeeperBoardOptions) {
    const keys: string[] = [];
    const logKey = pushLogKeys(keys);
    const store: Record<string, unknown> = {
        inventory: () => [],
        addMessage: (key: string, params?: Record<string, unknown>) => logKey(key, params as never),
        allyTacticFor: () => 'normal',
        dungeonActive: () => true,
        turnNumber: () => 1,
        currentWeather: () => null,
        floorConditions: () => [],
        belly: () => 100,
        phase: () => 'ally',
    };
    // Whatever else a strike tells the store (a damage trace, a sync) is a no-op.
    const quietStore = new Proxy(store, {
        get: (target, key) => target[key as string] ?? (() => undefined),
    });

    const swings: string[] = [];
    const leader = Object.assign(shopBody({ id: 'player', speciesName: 'Pikachu', isPlayer: true }, swings), {
        // The leader's adapter hears of each follow-up swing of a chain.
        beginChainedAttack: () => undefined,
    });
    const ally = shopBody({
        id: 'ally-1', speciesName: 'Frosmoth', isAlly: true, position: { x: 5, y: 5 }, moves: opts.moves, ...opts.ally,
    }, swings);
    const foe = shopBody({
        id: 'enemy-1', speciesName: 'Rattata', position: opts.foeAt ?? FOE_IN_FRONT, direction: 'left',
    });
    const keeper = shopBody({
        id: 'kecleon-shopkeeper', speciesName: 'Kecleon', position: opts.keeperAt ?? KEEPER_IN_ROOM,
        isPassive: opts.keeperCalm ?? true, stats: createKecleonStats(),
    });
    const enemies = opts.foeAt === null ? [keeper] : [foe, keeper];

    const floor = {
        getTileAt: (x: number, y: number) => {
            if (y < 0 || y > 11 || x < 0 || x > 25) return null;
            if (x === 12 || x === 13) return { type: 0 };
            return { type: 2, roomIndex: x < 12 ? 1 : 2 };
        },
    };
    const grid = new EntityGrid();
    const engine = new TurnEngine(quietStore as never, grid, floor as never, leader as never, {} as never);
    for (const body of [leader, ally, ...enemies]) grid.add(body);
    engine.setEnemies(enemies);
    const internals = engine as unknown as {
        running: boolean;
        ppTracker: { initEntity(id: string, moves: string[]): void; getMoveSlotsForEntity(id: string): { name: string; currentPp: number }[] | undefined };
        performLinkedEntityAttack(entity: DungeonEntity, action: EntityAction): Promise<void>;
        processEntity(entity: DungeonEntity, opts?: { deferAttack?: (run: () => Promise<void>, last: boolean) => void }): Promise<void>;
        playCombatStrikes(attacker: DungeonEntity, action: EntityAction, animation: Promise<void>): Promise<void>;
        answerDance(user: DungeonEntity, action: EntityAction): Promise<void>;
    };
    internals.running = true;
    internals.ppTracker.initEntity(leader.id, leader.moves);
    internals.ppTracker.initEntity(ally.id, ally.moves);

    const keeperFullHp = keeper.stats.hp;
    return {
        engine, grid, leader, ally, foe, keeper, keys, swings,
        keeperHurt: () => keeper.stats.hp < keeperFullHp,
        ppLeft: (move: string) =>
            internals.ppTracker.getMoveSlotsForEntity(ally.id)?.find(slot => slot.name === move)?.currentPp,
        /** The ally's attack, past its decision. */
        attack: (action: Omit<EntityAction, 'type'>) =>
            internals.performLinkedEntityAttack(ally, { type: 'attack', direction: ally.direction, ...action }),
        /** The ally's whole turn on `decision`; `beforeSwing` runs while its attack is queued. */
        turn: async (decision: EntityAction, beforeSwing?: () => void) => {
            ally.waitForAction = () => Promise.resolve(decision);
            const queued: (() => Promise<void>)[] = [];
            await internals.processEntity(ally, { deferAttack: run => queued.push(run) });
            beforeSwing?.();
            for (const run of queued) await run();
        },
        /** One resolved use of `moveName`, with whatever it sets off. */
        strike: (attacker: DungeonEntity, moveName: string) =>
            internals.playCombatStrikes(
                attacker, { type: 'attack', moveName, direction: attacker.direction }, Promise.resolve(),
            ),
        answerDance: (user: DungeonEntity, moveName: string) =>
            internals.answerDance(user, { type: 'attack', moveName, direction: user.direction }),
        moveTo: (body: DungeonEntity, to: GridPosition) => {
            grid.moveEntity(body, body.position, to);
        },
    };
}

/** Locks its holder into `moveName` (Encore). */
export function encoreOn(moveName: string): EntityStatus {
    return { type: 'encore', turnsLeft: 3, data: { moveName } };
}
