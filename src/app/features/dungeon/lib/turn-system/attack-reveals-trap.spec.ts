import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed, from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { AppEvents, EventBus } from '../../../../shared/events';
import { TrapType } from '../../../../shared/config/trap-table';
import { TerrainType, Tile } from '../../../../shared/lib/floor-generator';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';
import type { Direction8, GridPosition } from '../../../../shared/types/grid';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { pushLog } from '../../../../../testing/log-text';
import { DungeonStateManager } from '../dungeon-state';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, EntityAction } from './entity-types';
import type { PPTracker } from './pp-tracker';
import { TurnEngine, type HostStrikeTicket } from './turn-engine';

/**
 * The leader's regular attack finds a hidden trap on the tile in front (owner
 * 2026-12-22: "pressing a basic attack should check the tile infront of you
 * in a dungeon, if there is a trap, it should reveal the trap").
 *
 * Driven through the engine's own paths on a real floor state: the run loop
 * for the turn it costs, `executeLinkedChain` / `executeExtraSwing` as the
 * attack branch calls them, `executeHostStrike` for a co-op guest. What the
 * scene does with `TRAP_REVEALED` (the sprite, the party's report) is
 * `scenes/trap-draw.spec.ts`.
 */

const SIZE = 7;
const LEADER: GridPosition = { x: 3, y: 3 };
const RIGHT: GridPosition = { x: 4, y: 3 };
const DOWN_RIGHT: GridPosition = { x: 4, y: 4 };
const MOVES = ['Tackle', 'Ember'];

type Pos = Pick<GridPosition, 'x' | 'y'>;

/** An open room with rock at `walls`. */
function floorState(walls: readonly Pos[]): DungeonStateManager {
    const isWall = (x: number, y: number) => walls.some(w => w.x === x && w.y === y);
    const tiles: Tile[][] = [];
    for (let x = 0; x < SIZE; x++) {
        tiles[x] = [];
        for (let y = 0; y < SIZE; y++) {
            const tile = new Tile();
            tile.terrain_flags.terrain_type = isWall(x, y) ? TerrainType.TERRAIN_WALL : TerrainType.TERRAIN_NORMAL;
            tile.room_index = 0xff;
            tiles[x][y] = tile;
        }
    }
    const state = new DungeonStateManager();
    state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
    return state;
}

function body(id: string, at: Pos, over: Partial<DungeonEntity> = {}): DungeonEntity {
    return {
        id,
        speciesName: 'Rattata',
        pokemonId: '0019',
        position: { ...at },
        direction: 'left',
        stats: createEntityStats('Rattata', 20),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        updateStatusIndicator: vi.fn(),
        playDamageFlash: () => Promise.resolve(),
        destroy: () => undefined,
        ...over,
    } as unknown as DungeonEntity;
}

interface Setup {
    walls?: readonly Pos[];
    trap?: { at: Pos; type?: TrapType; revealed?: boolean };
    enemyAt?: Pos;
    iqSkills?: string[];
    statuses?: { type: string; turnsLeft: number }[];
    /** What the run loop's one prompt answers. */
    action?: EntityAction;
}

function harness(setup: Setup = {}) {
    const walls = setup.walls ?? [];
    const state = floorState(walls);
    const trapAt = setup.trap?.at;
    if (setup.trap) state.setTrapAt(setup.trap.at.x, setup.trap.at.y, setup.trap.type ?? TrapType.Mud, setup.trap.revealed);

    const messages: string[] = [];
    const keys: string[] = [];
    const push = pushLog(messages);
    let turns = 0;
    const store = {
        dungeonActive: () => turns < 1,
        turnNumber: () => turns,
        advanceTurn: () => void turns++,
        floorNumber: () => 2,
        belly: () => 100,
        depleteBelly: vi.fn(),
        currentWeather: () => null,
        tickWeather: vi.fn(() => null),
        inventory: () => [],
        removeFromInventory: vi.fn(() => 0),
        setMaxBelly: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: vi.fn(),
        setEndReason: vi.fn(),
        endDungeon: vi.fn(),
        addDamageTrace: vi.fn(),
        allyTacticFor: () => 'together',
        terrainData: () => null,
        addMessage: (...args: Parameters<typeof push>) => {
            const [line] = args;
            keys.push(typeof line === 'string' ? line : line.key);
            push(...args);
        },
    };
    const stats = createEntityStats('Pikachu', 20);
    stats.ability = 'Static';
    stats.secondAbility = undefined;
    stats.iqSkills = setup.iqSkills ?? [];
    const leader = {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { ...LEADER },
        direction: 'right' as Direction8,
        stats,
        moves: MOVES,
        isPlayer: true,
        isAlly: false,
        statuses: setup.statuses ?? [],
        setConfusionRedirect: vi.fn(),
        updateStatusIndicator: vi.fn(),
        waitForAction: () => Promise.resolve<EntityAction>(setup.action ?? { type: 'wait' }),
        executeAction: vi.fn(() => Promise.resolve()),
        getAttackHitDelayMs: () => 0,
        getAttackAnimMs: () => 0,
        beginChainedAttack: vi.fn(),
        playDamageFlash: () => Promise.resolve(),
        tickIdleWait: () => false,
        lockInput: vi.fn(),
        destroy: vi.fn(),
    };
    const grid = new EntityGrid();
    grid.add(leader as never);
    const engine = new TurnEngine(
        store as never,
        grid,
        {
            getTileAt: (x: number, y: number) => ({
                type: walls.some(w => w.x === x && w.y === y) ? 0 : 1,
                roomIndex: 0xff,
            }),
        } as never,
        leader as never,
        state as never,
    );
    const enemy = setup.enemyAt ? body('enemy-1', setup.enemyAt) : undefined;
    if (enemy) {
        grid.add(enemy);
        engine.setEnemies([enemy as never]);
    }
    const internals = engine as never as {
        ppTracker: PPTracker;
        running: boolean;
        executeLinkedChain(action: EntityAction): Promise<boolean>;
        executeExtraSwing(action: EntityAction, cast?: boolean): Promise<void>;
        executeHostStrike(action: EntityAction, send: () => HostStrikeTicket | null): Promise<boolean>;
        performEntityAttack(entity: DungeonEntity, action: EntityAction): Promise<unknown>;
    };
    internals.ppTracker.initEntity(leader.id, MOVES);
    engine.setMoveLinks(leader.id, [false]);
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockResolvedValue();

    const emit = vi.spyOn(EventBus, 'emit');
    const emitted = (event: string) => emit.mock.calls.filter(call => call[0] === event).map(call => call[1]);
    return {
        engine,
        internals,
        state,
        store,
        leader,
        enemy,
        messages,
        grid,
        turns: () => turns,
        trap: () => (trapAt ? state.getTileStateAt(trapAt.x, trapAt.y)?.hasTrap : undefined),
        reveals: () => emitted(AppEvents.TRAP_REVEALED),
        springs: () => emitted(AppEvents.TRAP_TRIGGERED),
        smashes: () => emitted(AppEvents.TRAP_DESTROYED),
        found: () => keys.filter(key => key === 'dungeon.log.trap.found').length,
        /** One attack turn, as the engine's attack branch runs it. */
        async attack(action: EntityAction): Promise<void> {
            internals.running = true;
            const cast = await internals.executeLinkedChain(action);
            await internals.executeExtraSwing(action, cast);
        },
        /** One attack turn on a floor another player hosts. */
        hostStrike(action: EntityAction, ticket: HostStrikeTicket | null): Promise<boolean> {
            internals.running = true;
            return internals.executeHostStrike(action, () => ticket);
        },
    };
}

const swing = (direction: Direction8): EntityAction => ({ type: 'attack', direction });

describe("the leader's regular attack finds the hidden trap in front (owner 2026-12-22)", () => {
    let draws = 0;

    beforeEach(() => {
        draws = 0;
        setGameplayRng(() => {
            draws++;
            return 0.5;
        });
    });

    afterEach(() => {
        vi.restoreAllMocks();
        resetGameplayRng();
    });

    it('reveals it through a real turn: drawn, on the minimap, not sprung, one turn spent', async () => {
        const h = harness({ trap: { at: RIGHT }, action: swing('right') });

        await h.engine.run();

        expect(h.trap()).toEqual({ trapType: TrapType.Mud, revealed: true });
        expect(h.reveals()).toEqual([{ ...RIGHT, trapType: TrapType.Mud }]);
        expect(h.springs()).toEqual([]);
        expect(h.smashes()).toEqual([]);
        expect(h.leader.position).toEqual(LEADER);
        expect(h.turns()).toBe(1);
        expect(h.leader.executeAction).toHaveBeenCalledOnce();
        expect(h.store.setMinimapPois.mock.lastCall?.[2]).toEqual([{ ...RIGHT, trapType: TrapType.Mud }]);
        // After the attack's own "But nothing happened.", not before it.
        expect(h.messages.at(-1)).toBe('Pikachu found a Mud Trap!');
        expect(h.messages.length).toBeGreaterThan(1);
        expect(h.engine.hasRevealedTrapAt(RIGHT)).toBe(true);
    });

    it('leaves the trap armed, with none of a Summon Trap’s uses spent', async () => {
        const h = harness({ trap: { at: RIGHT, type: TrapType.Summon } });
        await h.attack(swing('right'));
        expect(h.trap()?.revealed).toBe(true);
        expect(h.state.getTrapUses()).toEqual({});
    });

    it('an enemy on the trap is hit exactly as before, and the trap is found', async () => {
        const plain = harness({ enemyAt: RIGHT });
        await plain.attack(swing('right'));
        const plainDraws = draws;

        draws = 0;
        const trapped = harness({ enemyAt: RIGHT, trap: { at: RIGHT } });
        const fullHp = trapped.enemy!.stats.hp;
        await trapped.attack(swing('right'));

        expect(trapped.enemy!.stats.hp).toBeLessThan(fullHp);
        expect(trapped.enemy!.stats.hp).toBe(plain.enemy!.stats.hp);
        expect(draws).toBe(plainDraws);
        expect(trapped.trap()?.revealed).toBe(true);
        expect(trapped.springs()).toEqual([]);
    });

    it('a miss finds it too', async () => {
        setGameplayRng(() => 0.999);
        const h = harness({ enemyAt: RIGHT, trap: { at: RIGHT } });
        h.leader.stats.statStages.accuracy = 0;
        const fullHp = h.enemy!.stats.hp;
        await h.attack(swing('right'));
        expect(h.enemy!.stats.hp).toBe(fullHp);
        expect(h.trap()?.revealed).toBe(true);
    });

    it('draws no random number at an empty tile', async () => {
        const h = harness({ trap: { at: RIGHT } });
        await h.attack(swing('right'));
        const withTrap = draws;
        draws = 0;
        await harness().attack(swing('right'));
        expect(withTrap).toBe(draws);
    });

    it('looks at the one tile in front, and nowhere else', async () => {
        for (const at of [{ x: 5, y: 3 }, { x: 2, y: 3 }, { x: 3, y: 4 }, DOWN_RIGHT, LEADER]) {
            const h = harness({ trap: { at } });
            await h.attack(swing('right'));
            expect(h.trap()?.revealed).toBe(false);
        }
    });

    it('a diagonal follows the reach of the regular attack round a wall corner', async () => {
        const open = harness({ trap: { at: DOWN_RIGHT } });
        open.leader.direction = 'down-right';
        await open.attack(swing('down-right'));
        expect(open.trap()?.revealed).toBe(true);

        for (const wall of [{ x: 4, y: 3 }, { x: 3, y: 4 }]) {
            const h = harness({ trap: { at: DOWN_RIGHT }, walls: [wall] });
            h.leader.direction = 'down-right';
            await h.attack(swing('down-right'));
            expect(h.trap()?.revealed).toBe(false);
            expect(h.found()).toBe(0);
        }
    });

    it('a move at the same tile finds nothing, Tackle included', async () => {
        for (const moveName of MOVES) {
            const h = harness({ trap: { at: RIGHT } });
            await h.attack({ type: 'attack', moveName, direction: 'right' });
            expect(h.trap()?.revealed).toBe(false);
            expect(h.reveals()).toEqual([]);
        }
    });

    it('Struggle finds nothing: it is a move, though it swings like the regular attack', async () => {
        const h = harness({ trap: { at: RIGHT } });
        for (const move of MOVES) h.internals.ppTracker.drainPP('player', move);
        await h.attack({ type: 'attack', moveName: 'Tackle', direction: 'right' });
        expect(h.messages.join(' ')).toMatch(/struggle/i);
        expect(h.trap()?.revealed).toBe(false);
    });

    it("a partner's and an enemy's regular attack find nothing", async () => {
        for (const over of [{ isAlly: true }, { isAlly: false }]) {
            const h = harness({ trap: { at: { x: 4, y: 1 } } });
            const attacker = body('other-1', { x: 3, y: 1 }, { ...over, direction: 'right' });
            h.grid.add(attacker);
            h.internals.running = true;
            await h.internals.performEntityAttack(attacker, swing('right'));
            expect(h.trap()?.revealed).toBe(false);
        }
    });

    it('a found trap and a Wonder Tile are not news: no event and no line', async () => {
        for (const trap of [
            { at: RIGHT, revealed: true },
            { at: RIGHT, type: TrapType.WonderTile, revealed: true },
        ]) {
            const h = harness({ trap });
            await h.attack(swing('right'));
            expect(h.reveals()).toEqual([]);
            expect(h.found()).toBe(0);
        }
    });

    it('a second swing in the same turn says it once', async () => {
        const h = harness({ trap: { at: RIGHT }, iqSkills: ['Quick Striker'] });
        await h.attack(swing('right'));
        expect(h.leader.executeAction).toHaveBeenCalledTimes(2);
        expect(h.found()).toBe(1);
    });

    it('a leader too frightened to attack swings at nothing, so finds nothing', async () => {
        const h = harness({ trap: { at: RIGHT }, statuses: [{ type: 'terrified', turnsLeft: 3 }] });
        await h.attack(swing('right'));
        expect(h.trap()?.revealed).toBe(false);
    });

    describe('a co-op guest, whose attack the floor host resolves', () => {
        const landed = (swungTo?: Direction8): HostStrikeTicket => ({
            settled: Promise.resolve(true),
            swungTo: () => swungTo,
        });

        it('finds it on its own screen once the attack has landed', async () => {
            const h = harness({ trap: { at: RIGHT } });
            await h.hostStrike(swing('right'), landed('right'));
            expect(h.reveals()).toEqual([{ ...RIGHT, trapType: TrapType.Mud }]);
            expect(h.found()).toBe(1);
            expect(draws).toBe(0);
        });

        it('finds nothing with an attack that was lost or never sent', async () => {
            const lost = harness({ trap: { at: RIGHT } });
            await lost.hostStrike(swing('right'), { settled: Promise.resolve(false), swungTo: () => undefined });
            expect(lost.trap()?.revealed).toBe(false);

            const unsent = harness({ trap: { at: RIGHT } });
            await unsent.hostStrike(swing('right'), null);
            expect(unsent.trap()?.revealed).toBe(false);
        });

        it('finds nothing with a move or a Struggle', async () => {
            const move = harness({ trap: { at: RIGHT } });
            await move.hostStrike({ type: 'attack', moveName: 'Tackle', direction: 'right' }, landed('right'));
            expect(move.trap()?.revealed).toBe(false);

            const dry = harness({ trap: { at: RIGHT } });
            for (const name of MOVES) dry.internals.ppTracker.drainPP('player', name);
            await dry.hostStrike({ type: 'attack', moveName: 'Tackle', direction: 'right' }, landed('right'));
            expect(dry.trap()?.revealed).toBe(false);
        });

        it('a confused swing looks where the host rolled it, and nowhere when it was held', async () => {
            const confused: EntityAction = { ...swing('right'), deferredSwing: true };
            const aimed = harness({ trap: { at: RIGHT } });
            await aimed.hostStrike(confused, landed('down-right'));
            expect(aimed.trap()?.revealed).toBe(false);

            const rolled = harness({ trap: { at: DOWN_RIGHT } });
            await rolled.hostStrike(confused, landed('down-right'));
            expect(rolled.trap()?.revealed).toBe(true);

            const held = harness({ trap: { at: RIGHT } });
            await held.hostStrike(confused, landed(undefined));
            expect(held.trap()?.revealed).toBe(false);
        });
    });
});
