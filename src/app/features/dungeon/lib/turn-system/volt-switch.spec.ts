import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the one shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { CombatResolver } from './combat-resolver';
import { EntityGrid } from './entity-grid';
import { TurnEngine } from './turn-engine';
import { createEntityStats } from './entity-stats-factory';
import { resolvePartyStrike } from './party-strike-resolver';
import { RemotePeerEntity } from './remote-peer-entity';
import { VOLT_SWITCH_MOVE } from './move-support';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { FLOOR_SEED, partyStrikeWorld } from '../../../../../testing/party-strike.harness';
import { pushLog } from '../../../../../testing/log-text';
import type { DungeonEntity, EntityStatus, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * Volt Switch (Gates to Infinity, Super Mystery Dungeon; Bulbapedia: "If
 * there is a teammate right behind the user, the user will switch positions
 * with the teammate"). The resolver finds the teammate and asks the engine
 * for the trade (`swapTeammates`); on a shared floor the floor host records
 * it for its ordered `peerMoved`s instead (floor-sim.spec.ts has those).
 */

function body(
    overrides: Partial<DungeonEntity> & Pick<DungeonEntity, 'id' | 'speciesName'>,
): DungeonEntity {
    return {
        pokemonId: '0000',
        position: { x: 1, y: 1 },
        direction: 'right',
        stats: createEntityStats(overrides.speciesName, 20),
        moves: ['Volt Switch'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    };
}

const at = (entity: DungeonEntity): GridPosition => ({ ...entity.position });

/** A board whose `swapTeammates` trades the two tiles, as the solo engine does. */
function board(entities: DungeonEntity[]) {
    const messages: string[] = [];
    const swaps: [string, string][] = [];
    const context: TurnEngineContext = {
        getEntityAt: pos => entities.find(e => e.stats.hp > 0 && e.position.x === pos.x && e.position.y === pos.y),
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        getRoomIndex: () => 1,
        getEntitiesById: id => entities.find(e => e.id === id),
        getAllCombatants: () => entities.filter(e => e.stats.hp > 0),
        addMessage: pushLog(messages),
        removeEntity: () => undefined,
        swapTeammates: (user, mate) => {
            swaps.push([user.id, mate.id]);
            const from = at(user);
            user.position = at(mate);
            mate.position = from;
            return true;
        },
    };
    return { context, messages, swaps };
}

function cast(user: DungeonEntity, context: TurnEngineContext, direction = user.direction) {
    return CombatResolver.resolve(user, { type: 'attack', moveName: VOLT_SWITCH_MOVE, direction }, context);
}

/** The leader at (2, 2) facing right, a foe in front of it. */
function leaderAndFoe() {
    const leader = body({ id: 'leader', speciesName: 'Pikachu', isPlayer: true, position: { x: 2, y: 2 } });
    const foe = body({ id: 'foe', speciesName: 'Rattata', position: { x: 3, y: 2 }, direction: 'left' });
    return { leader, foe };
}

beforeEach(() => setGameplayRng(() => 0.5));
afterEach(() => resetGameplayRng());

describe('Volt Switch: the user trades tiles with the teammate right behind it', () => {
    it('hits the foe in front, then the leader and the ally behind it trade tiles', () => {
        const { leader, foe } = leaderAndFoe();
        const ally = body({ id: 'ally', speciesName: 'Eevee', isAlly: true, position: { x: 1, y: 2 } });
        const { context, messages, swaps } = board([leader, foe, ally]);
        const hpBefore = foe.stats.hp;

        const results = cast(leader, context);

        expect(results[0].targetId).toBe('foe');
        expect(foe.stats.hp).toBeLessThan(hpBefore);
        expect(swaps).toEqual([['leader', 'ally']]);
        expect(at(leader)).toEqual({ x: 1, y: 2 });
        expect(at(ally)).toEqual({ x: 2, y: 2 });
        expect(messages.at(-1)).toBe('Pikachu switched places with Eevee!');
    });

    it('moves nobody when no teammate stands behind it', () => {
        const { leader, foe } = leaderAndFoe();
        // A teammate beside it, not behind, and an empty tile behind.
        const ally = body({ id: 'ally', speciesName: 'Eevee', isAlly: true, position: { x: 2, y: 3 } });
        const { context, messages, swaps } = board([leader, foe, ally]);

        cast(leader, context);

        expect(swaps).toEqual([]);
        expect(at(leader)).toEqual({ x: 2, y: 2 });
        expect(at(ally)).toEqual({ x: 2, y: 3 });
        expect(messages.some(line => line.includes('switched places'))).toBe(false);
    });

    it('never trades with a foe, a decoy or a fainted teammate behind it', () => {
        const behind = { x: 1, y: 2 };
        for (const occupant of [
            body({ id: 'foe-behind', speciesName: 'Zubat', position: behind }),
            body({ id: 'decoy', speciesName: 'Eevee', isAlly: true, isDecoy: true, position: behind }),
        ]) {
            const { leader, foe } = leaderAndFoe();
            const { context, swaps } = board([leader, foe, occupant]);
            cast(leader, context);
            expect(swaps).toEqual([]);
        }
    });

    it('goes by the direction the move went, a confused swing included', () => {
        const { leader, foe } = leaderAndFoe();
        // Swung up (a confused roll): behind is below it, not to its left.
        const left = body({ id: 'left', speciesName: 'Eevee', isAlly: true, position: { x: 1, y: 2 } });
        const below = body({ id: 'below', speciesName: 'Oddish', isAlly: true, position: { x: 2, y: 3 } });
        const { context, swaps } = board([leader, foe, left, below]);

        cast(leader, context, 'up');

        expect(swaps).toEqual([['leader', 'below']]);
    });

    it('trades even when nothing stands in front: the move was used', () => {
        const leader = body({ id: 'leader', speciesName: 'Pikachu', isPlayer: true, position: { x: 2, y: 2 } });
        const ally = body({ id: 'ally', speciesName: 'Eevee', isAlly: true, position: { x: 1, y: 2 } });
        const { context, swaps } = board([leader, ally]);

        cast(leader, context);

        expect(swaps).toEqual([['leader', 'ally']]);
    });

    it('Ingrain holds either body where it is', () => {
        const ingrain: EntityStatus = { type: 'ingrain', turnsLeft: -1 };
        for (const rooted of ['leader', 'ally'] as const) {
            const { leader, foe } = leaderAndFoe();
            const ally = body({ id: 'ally', speciesName: 'Eevee', isAlly: true, position: { x: 1, y: 2 } });
            (rooted === 'leader' ? leader : ally).statuses = [{ ...ingrain }];
            const { context, messages, swaps } = board([leader, foe, ally]);
            cast(leader, context);
            expect(swaps).toEqual([]);
            expect(messages.some(line => line.includes('roots held it in place'))).toBe(true);
        }
    });

    it('a wild Pokémon trades with the wild Pokémon behind it', () => {
        const emolga = body({ id: 'emolga', speciesName: 'Emolga', position: { x: 4, y: 2 }, direction: 'left' });
        const pal = body({ id: 'pal', speciesName: 'Rattata', position: { x: 5, y: 2 }, direction: 'left' });
        const leader = body({ id: 'leader', speciesName: 'Pikachu', isPlayer: true, position: { x: 3, y: 2 } });
        const { context, swaps } = board([emolga, pal, leader]);

        cast(emolga, context);

        expect(swaps).toEqual([['emolga', 'pal']]);
        expect(at(emolga)).toEqual({ x: 5, y: 2 });
        expect(at(pal)).toEqual({ x: 4, y: 2 });
    });

    it('says nothing of a trade the engine refused', () => {
        const { leader, foe } = leaderAndFoe();
        const ally = body({ id: 'ally', speciesName: 'Eevee', isAlly: true, position: { x: 1, y: 2 } });
        const { context, messages } = board([leader, foe, ally]);
        context.swapTeammates = () => false;

        cast(leader, context);

        expect(at(leader)).toEqual({ x: 2, y: 2 });
        expect(messages.some(line => line.includes('switched places'))).toBe(false);
    });
});

describe('Volt Switch on a shared floor (doc 55): the floor host records the trade', () => {
    /** The teammate's mirror at (2, 2) facing right, with `behind` at (1, 2). */
    function world(behind: (mirror: RemotePeerEntity) => DungeonEntity | undefined) {
        const base = partyStrikeWorld();
        const mate = behind(base.mirror);
        const ctx: TurnEngineContext = {
            ...base.ctx,
            getEntityAt: pos =>
                mate && mate.position.x === pos.x && mate.position.y === pos.y ? mate : base.ctx.getEntityAt(pos),
            swapTeammates: () => {
                throw new Error('a player is never moved by the host’s engine');
            },
        };
        const run = () =>
            resolvePartyStrike(ctx, base.mirror, { moveName: VOLT_SWITCH_MOVE, direction: 'right' }, { floorSeed: FLOOR_SEED, seq: 1 }, { localPeerId: 'aaa-host' });
        return { ...base, mate, run };
    }

    it('names the teammate player behind, and moves neither body', () => {
        const { mirror, mate, run } = world(() => new RemotePeerEntity('ccc-peer', 'Eevee', 12, { x: 1, y: 2 }));
        const resolution = run();

        expect(resolution.swapWith).toBe('ccc-peer');
        expect(at(mirror)).toEqual({ x: 2, y: 2 });
        expect(at(mate!)).toEqual({ x: 1, y: 2 });
        expect(resolution.log.some(line => line.key === 'dungeon.log.combat.switched-places')).toBe(true);
        expect(resolution.self.warp).toBeUndefined();
    });

    it("names the host itself when it is the host's leader behind", () => {
        const { run } = world(() => body({ id: 'player', speciesName: 'Eevee', isPlayer: true, position: { x: 1, y: 2 } }));
        expect(run().swapWith).toBe('aaa-host');
    });

    it('names nobody with no teammate behind', () => {
        const { run } = world(() => undefined);
        const resolution = run();
        expect(resolution.swapWith).toBeUndefined();
        expect(resolution.log.some(line => line.key === 'dungeon.log.combat.switched-places')).toBe(false);
    });
});

describe("Volt Switch in the turn engine (`TurnEngine.swapTeammates`)", () => {
    /** A body whose walks are recorded and never settle on their own. */
    function walker(id: string, x: number, y: number, side: 'ally' | 'enemy') {
        const walks: GridPosition[] = [];
        const entity = body({
            id,
            speciesName: 'Rattata',
            position: { x, y },
            isAlly: side === 'ally',
            statuses: [],
            executeAction: action => {
                if (action.type === 'move' && action.targetPosition) walks.push({ ...action.targetPosition });
                return new Promise<void>(() => undefined);
            },
        });
        return { entity, walks };
    }

    function makeEngine(bodies: DungeonEntity[]) {
        const grid = new EntityGrid();
        for (const entity of bodies) grid.add(entity);
        const store = { inventory: () => [], addMessage: () => undefined, syncEntities: vi.fn(), setPhase: vi.fn() };
        const player = {
            id: 'player', speciesName: 'Pikachu', pokemonId: '0025', position: { x: 0, y: 0 }, direction: 'down' as const,
            stats: createEntityStats('Pikachu', 5), moves: ['Volt Switch'], isPlayer: true, isAlly: false, statuses: [],
            lockInput: vi.fn(),
        };
        const engine = new TurnEngine(store as never, grid, { getTileAt: () => null } as never, player as never, {} as never);
        engine.setEnemies(bodies.filter(entity => !entity.isAlly && !entity.isPlayer));
        const internals = engine as unknown as { playSwapWalks(): void; strikeLog: unknown[] | null; strikeSwap: string | null };
        return { engine, grid, player: player as unknown as DungeonEntity, internals };
    }

    it('solo: the grid trades at once, and both bodies walk once the swing is over', () => {
        const a = walker('ally-a', 4, 4, 'ally');
        const b = walker('ally-b', 3, 4, 'ally');
        const { engine, grid, internals } = makeEngine([a.entity, b.entity]);

        expect(engine.swapTeammates(a.entity, b.entity)).toBe(true);
        expect(at(a.entity)).toEqual({ x: 3, y: 4 });
        expect(grid.getAt({ x: 3, y: 4 })).toBe(a.entity);
        expect(grid.getAt({ x: 4, y: 4 })).toBe(b.entity);
        expect(a.walks).toEqual([]);

        internals.playSwapWalks();
        expect(a.walks).toEqual([{ x: 3, y: 4 }]);
        expect(b.walks).toEqual([{ x: 4, y: 4 }]);
    });

    it('shared floor: the host trades two of its wild Pokémon and announces both steps, user first', () => {
        const user = walker('enemy-0', 4, 4, 'enemy');
        const mate = walker('enemy-1', 5, 4, 'enemy');
        const { engine, internals } = makeEngine([user.entity, mate.entity]);
        engine.mpRoundMode = () => true;
        const announced: [string, GridPosition | undefined][] = [];
        engine.onEnemyActed = (enemy, action) => announced.push([enemy.id, action.targetPosition]);

        expect(engine.swapTeammates(user.entity, mate.entity)).toBe(true);
        expect(announced).toEqual([]);
        internals.playSwapWalks();
        expect(announced).toEqual([['enemy-0', { x: 5, y: 4 }], ['enemy-1', { x: 4, y: 4 }]]);
    });

    it('shared floor: refuses what only one screen could move', () => {
        const a = walker('escort-a', 4, 4, 'ally');
        const b = walker('escort-b', 3, 4, 'ally');
        const { engine, player } = makeEngine([a.entity, b.entity]);
        engine.mpRoundMode = () => true;
        expect(engine.swapTeammates(a.entity, b.entity)).toBe(false);
        expect(engine.swapTeammates(player, a.entity)).toBe(false);
        expect(at(a.entity)).toEqual({ x: 4, y: 4 });
        // A puppet's wild Pokémon are the host's to move.
        const user = walker('enemy-0', 6, 6, 'enemy');
        const mate = walker('enemy-1', 7, 6, 'enemy');
        const puppet = makeEngine([user.entity, mate.entity]).engine;
        puppet.mpRoundMode = () => true;
        puppet.puppetEnemyPhase = () => true;
        expect(puppet.swapTeammates(user.entity, mate.entity)).toBe(false);
    });

    it("the host's own strike records the teammate player for the floor host to order, once", () => {
        const { engine, player, internals } = makeEngine([]);
        const mate = new RemotePeerEntity('ccc-peer', 'Eevee', 12, { x: 1, y: 0 });
        engine.mpRoundMode = () => true;
        // Outside a mirrored strike, or with nobody to order it: refused.
        expect(engine.swapTeammates(player, mate)).toBe(false);
        internals.strikeLog = [];
        expect(engine.swapTeammates(player, mate)).toBe(false);
        engine.partySwapsOrdered = () => true;
        expect(engine.swapTeammates(player, mate)).toBe(true);
        expect(internals.strikeSwap).toBe('ccc-peer');
        expect(engine.swapTeammates(player, mate)).toBe(false);
        expect(at(player)).toEqual({ x: 0, y: 0 });
        expect(at(mate)).toEqual({ x: 1, y: 0 });
    });

    it("a puppet replays a wild pair's trade from the host's two ordered steps", () => {
        const user = walker('enemy-0', 4, 4, 'enemy');
        const mate = walker('enemy-1', 5, 4, 'enemy');
        const { engine, grid } = makeEngine([user.entity, mate.entity]);
        engine.puppetEnemyPhase = () => true;

        // The replay itself is not this spec's: only that the attack was Volt Switch.
        void engine.applyReplicatedEnemyAttack('enemy-0', 'left', VOLT_SWITCH_MOVE, []).catch(() => undefined);
        engine.applyReplicatedEnemyMove('enemy-0', { x: 5, y: 4 }, 'right');
        engine.applyReplicatedEnemyMove('enemy-1', { x: 4, y: 4 }, 'left');

        expect(at(user.entity)).toEqual({ x: 5, y: 4 });
        expect(at(mate.entity)).toEqual({ x: 4, y: 4 });
        expect(grid.getAt({ x: 5, y: 4 })).toBe(user.entity);
        expect(grid.getAt({ x: 4, y: 4 })).toBe(mate.entity);
    });

    it('a puppet still holds any other ordered step onto a standing body', () => {
        const user = walker('enemy-0', 4, 4, 'enemy');
        const mate = walker('enemy-1', 5, 4, 'enemy');
        const { engine } = makeEngine([user.entity, mate.entity]);
        engine.puppetEnemyPhase = () => true;

        engine.applyReplicatedEnemyMove('enemy-0', { x: 5, y: 4 }, 'right');

        expect(at(user.entity)).toEqual({ x: 4, y: 4 });
        expect(at(mate.entity)).toEqual({ x: 5, y: 4 });
    });
});
