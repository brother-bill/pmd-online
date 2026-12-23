import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom — the ONE shared factory, never a hand-rolled stub.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, describe, expect, it } from 'vitest';
import { TurnEngine, type HostStrikeRequest, type HostStrikeTicket, type PlayerStrike } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { PPTracker } from './pp-tracker';
import type { EntityAction } from './entity-types';
import type { WeatherType } from './dungeon-turn.store';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';
import { DungeonStateManager } from '../dungeon-state';

/**
 * The leader's weather move sets the weather only when the cast goes off.
 * `checkWeatherMove` used to sit after the leader's whole refusal chain, so a
 * sealed Hail, a Taunted one, a Hail cast while the leader must Struggle and
 * a Hail at 0 PP all turned the floor to Hail anyway, and said so.
 *
 * The same turn on the wire: the other screens flip the floor from the
 * mirrored strike's move name (`renderPeerAttack` → `applyWeatherMove`), and
 * a peer's flip on the floor host is the party's sky. So a refused cast
 * mirrors as the regular attack, Struggle with its `struggle` mark (still a
 * move for EXP, owner 2026-12-07), and the host-combat path sets no weather
 * for a Struggle either.
 *
 * Driven through the engine's own attack paths (`executeLinkedChain` then
 * `executeExtraSwing`, as the attack branch calls them; `executeHostStrike`;
 * and one whole turn of the loop for what it commits) on an open floor.
 */

const OPEN_FLOOR = { getTileAt: () => ({ type: 1, roomIndex: 0 }) };

/** A 3×3 room with nothing on it: the floor the loop's turn reads. */
function openRoom(): DungeonStateManager {
    const tiles: Tile[][] = [];
    for (let x = 0; x < 3; x++) {
        tiles[x] = [];
        for (let y = 0; y < 3; y++) {
            const tile = new Tile();
            tile.terrain_flags.terrain_type = TerrainType.TERRAIN_NORMAL;
            tile.room_index = 0;
            tiles[x][y] = tile;
        }
    }
    const state = new DungeonStateManager();
    state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
    return state;
}
const MOVES = ['Hail', 'Tackle'];

interface Setup {
    /** The floor's weather before the turn. */
    weather?: WeatherType | null;
    /** The turn the loop is given (one whole turn: `turn`). */
    action?: EntityAction;
}

function harness(setup: Setup = {}) {
    let weather: { type: WeatherType; turns: number } | null =
        setup.weather ? { type: setup.weather, turns: 5 } : null;
    let active = true;
    let turns = 0;
    const known = {
        dungeonActive: () => active,
        turnNumber: () => turns,
        advanceTurn: () => void turns++,
        floorNumber: () => 1,
        belly: () => 100,
        depleteBelly: vi.fn(),
        currentWeather: () => weather?.type ?? null,
        tickWeather: vi.fn(() => null),
        setWeather: vi.fn((type: WeatherType, turnsLeft: number) => {
            weather = { type, turns: turnsLeft };
        }),
        clearWeather: vi.fn(() => {
            weather = null;
        }),
        floorConditions: () => [],
        setFloorCondition: vi.fn(),
        clearFloorCondition: vi.fn(),
        inventory: () => [],
        removeFromInventory: vi.fn(() => 0),
        addMessage: vi.fn(),
        addDamageTrace: vi.fn(),
        syncEntities: vi.fn(),
        setPhase: vi.fn(),
        setEndReason: vi.fn(),
        endDungeon: vi.fn(),
        markExplored: vi.fn(),
        setMinimapPois: vi.fn(),
        terrainData: () => null,
        phase: () => 'player',
        allyTacticFor: () => 'together',
        allyTactic: () => 'normal' as const,
        isMpPuppet: () => false,
        isAllyMoveOff: () => false,
    };
    // The whole turn (`turn`) reaches more of the store than the weather;
    // whatever this spec does not read is a quiet spy.
    const extras = new Map<string, ReturnType<typeof vi.fn>>();
    const store = new Proxy(known, {
        get(target, key: string) {
            if (key in target) return target[key as keyof typeof target];
            if (!extras.has(key)) extras.set(key, vi.fn());
            return extras.get(key);
        },
    });
    const stats = createEntityStats('Snorunt', 20);
    stats.ability = 'Inner Focus';
    stats.secondAbility = undefined;
    stats.iqSkills = [];
    const leader = {
        id: 'player',
        speciesName: 'Snorunt',
        pokemonId: '0361',
        position: { x: 1, y: 1 },
        direction: 'down' as const,
        stats,
        moves: MOVES,
        isPlayer: true,
        isAlly: false,
        statuses: [] as { type: string; turnsLeft: number }[],
        setConfusionRedirect: vi.fn(),
        lockInput: vi.fn(),
        tickIdleWait: () => false,
        getAttackHitDelayMs: () => 0,
        getAttackAnimMs: () => 0,
        beginChainedAttack: vi.fn(),
        // The one turn `turn` plays: the loop stops at the next check.
        waitForAction: () => {
            active = false;
            return Promise.resolve<EntityAction>(setup.action ?? { type: 'wait' });
        },
        executeAction: vi.fn(() => Promise.resolve()),
        destroy: vi.fn(),
    };
    const grid = new EntityGrid();
    grid.add(leader as never);
    const engine = new TurnEngine(store as never, grid, OPEN_FLOOR as never, leader as never, openRoom() as never);
    engine.setMoveLinks(leader.id, [false, false]);
    vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame').mockResolvedValue();
    vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs').mockResolvedValue();
    const internals = engine as never as {
        ppTracker: PPTracker;
        running: boolean;
        attackMirror: { action: EntityAction; sent: boolean; refused?: boolean } | null;
        executeLinkedChain(action: EntityAction): Promise<boolean>;
        executeExtraSwing(action: EntityAction, cast?: boolean): Promise<void>;
        executeHostStrike(
            action: EntityAction,
            send: (strike: HostStrikeRequest) => HostStrikeTicket | null,
        ): Promise<boolean>;
    };
    internals.ppTracker.initEntity(leader.id, MOVES);
    internals.running = true;

    /** Every strike that went on the wire at its hit frame. */
    const strikes: PlayerStrike[] = [];
    engine.onPlayerStrikeHit = strike => void strikes.push(strike);
    /** What the loop mirrored after the turn (a turn with no strike out). */
    const committed: EntityAction[] = [];

    return {
        engine,
        store,
        leader,
        internals,
        strikes,
        committed,
        /** Leave no PP on `move`. */
        drain(move: string): void {
            internals.ppTracker.drainPP(leader.id, move);
        },
        /** One attack, as the engine's attack branch runs it (`attackMirror` armed). */
        async attack(action: EntityAction): Promise<{ refused: boolean }> {
            const mirror = { action, sent: false } as { action: EntityAction; sent: boolean; refused?: boolean };
            internals.attackMirror = mirror;
            const cast = await internals.executeLinkedChain(action);
            await internals.executeExtraSwing(action, cast);
            internals.attackMirror = null;
            return { refused: mirror.refused === true };
        },
        /** One whole turn of the party loop (`setup.action`), and the run ends. */
        async turn(): Promise<void> {
            // The same floor: a run start would lift the Seal Trap's seal.
            engine.continueFloor();
            engine.mpRoundMode = () => true;
            engine.onPlayerActionCommitted = action => void committed.push(action);
            await engine.run();
        },
        logged: (key: string) => store.addMessage.mock.calls.some(call => call[0] === key),
    };
}

const HAIL: EntityAction = { type: 'attack', moveName: 'Hail', direction: 'down' };

type Harness = ReturnType<typeof harness>;

/** Each way the leader's Hail is turned away, and the line that says so. */
const REFUSALS: { name: string; line: string; arrange: (h: Harness) => void }[] = [
    {
        name: 'a sealed Hail',
        line: 'dungeon.log.move.sealed',
        arrange: h => {
            h.leader.stats.sealedMoves = ['Hail'];
        },
    },
    {
        name: 'a Taunted Hail',
        line: 'dungeon.log.move.taunted',
        arrange: h => {
            h.leader.statuses = [{ type: 'taunt', turnsLeft: 3 }];
        },
    },
    {
        name: 'a Hail while the leader must Struggle',
        line: 'dungeon.log.move.struggle',
        arrange: h => {
            for (const move of MOVES) h.drain(move);
        },
    },
    {
        name: 'a Hail at 0 PP',
        line: 'dungeon.log.move.no-pp',
        arrange: h => h.drain('Hail'),
    },
];

afterEach(() => {
    resetGameplayRng();
    vi.restoreAllMocks();
});

describe('the leader\'s weather move sets the weather only when it is cast', () => {
    it('a Hail that goes off sets Hail for 10 turns, says so, and goes out as Hail', async () => {
        setGameplayRng(() => 0.5);
        const h = harness();

        const { refused } = await h.attack(HAIL);

        expect(h.store.setWeather).toHaveBeenCalledExactlyOnceWith('hail', 10);
        expect(h.engine.getWeather()).toBe('hail');
        expect(h.store.addMessage).toHaveBeenCalledWith('dungeon.log.weather.changed', { weather: 'hail' });
        expect(refused).toBe(false);
        expect(h.strikes.every(strike => strike.action.moveName === 'Hail')).toBe(true);
    });

    for (const refusal of REFUSALS) {
        it(`${refusal.name} leaves the weather as it was and logs no change`, async () => {
            setGameplayRng(() => 0.5);
            const h = harness({ weather: 'rain' });
            refusal.arrange(h);

            const { refused } = await h.attack(HAIL);

            expect(h.logged(refusal.line)).toBe(true);
            expect(h.store.setWeather).not.toHaveBeenCalled();
            expect(h.engine.getWeather()).toBe('rain');
            expect(h.logged('dungeon.log.weather.changed')).toBe(false);
            // On the wire it is not a Hail either: no other screen (and not
            // the floor host, whose sky is the party's) sets one.
            expect(refused).toBe(true);
            expect(h.strikes.every(strike => strike.action.moveName === undefined)).toBe(true);
        });
    }

    it('a Struggle goes out as the regular attack, marked a Struggle (a move for EXP)', async () => {
        setGameplayRng(() => 0.5);
        const h = harness();
        for (const move of MOVES) h.drain(move);

        await h.attack(HAIL);

        expect(h.strikes).toHaveLength(1);
        expect(h.strikes[0].action.moveName).toBeUndefined();
        expect(h.strikes[0].struggle).toBe(true);
        expect(h.strikes[0].followUp).toBe(false);
    });
});

describe('the turn a refused Hail spends is mirrored as the regular attack', () => {
    it('a sealed Hail: the loop commits the attack with no move name', async () => {
        setGameplayRng(() => 0.5);
        const h = harness({ action: HAIL });
        h.leader.stats.sealedMoves = ['Hail'];

        await h.turn();

        expect(h.strikes).toEqual([]);
        expect(h.committed).toHaveLength(1);
        expect(h.committed[0]).toMatchObject({ type: 'attack', direction: 'down' });
        expect(h.committed[0].moveName).toBeUndefined();
        expect(h.engine.getWeather()).toBeNull();
    });

    it('a Hail that goes off is mirrored as Hail (the control)', async () => {
        setGameplayRng(() => 0.5);
        const h = harness({ action: HAIL });

        await h.turn();

        const mirrored = [...h.strikes.map(strike => strike.action), ...h.committed];
        expect(mirrored).toHaveLength(1);
        expect(mirrored[0].moveName).toBe('Hail');
        expect(h.engine.getWeather()).toBe('hail');
    });
});

describe('a host-combat floor\'s leader (executeHostStrike)', () => {
    const landed = (sent: HostStrikeRequest[]) => (strike: HostStrikeRequest): HostStrikeTicket => {
        sent.push(strike);
        return { settled: Promise.resolve(true), swungTo: () => undefined };
    };

    it('a Hail the host resolved sets Hail', async () => {
        setGameplayRng(() => 0.5);
        const h = harness();
        const sent: HostStrikeRequest[] = [];

        expect(await h.internals.executeHostStrike(HAIL, landed(sent))).toBe(true);

        expect(sent[0].action.moveName).toBe('Hail');
        expect(h.engine.getWeather()).toBe('hail');
        expect(h.logged('dungeon.log.weather.changed')).toBe(true);
    });

    it('a Struggle sets no weather: the Hail picked never went off', async () => {
        setGameplayRng(() => 0.5);
        const h = harness({ weather: 'rain' });
        for (const move of MOVES) h.drain(move);
        const sent: HostStrikeRequest[] = [];

        expect(await h.internals.executeHostStrike(HAIL, landed(sent))).toBe(true);

        expect(sent[0].struggle).toBe(true);
        expect(sent[0].action.moveName).toBeUndefined();
        expect(h.store.setWeather).not.toHaveBeenCalled();
        expect(h.engine.getWeather()).toBe('rain');
        expect(h.logged('dungeon.log.weather.changed')).toBe(false);
    });

    it('a sealed Hail goes nowhere and sets nothing', async () => {
        setGameplayRng(() => 0.5);
        const h = harness();
        h.leader.stats.sealedMoves = ['Hail'];
        const sent: HostStrikeRequest[] = [];

        expect(await h.internals.executeHostStrike(HAIL, landed(sent))).toBe(false);

        expect(sent).toEqual([]);
        expect(h.engine.getWeather()).toBeNull();
        expect(h.logged('dungeon.log.weather.changed')).toBe(false);
    });
});
