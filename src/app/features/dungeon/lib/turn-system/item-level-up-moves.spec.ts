import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { ITEM_REGISTRY } from '../../../../shared/config/item-registry';
import { BALANCE } from '../../../../shared/config/balance.config';
import { toLogLine, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';
import { xpForLevel } from '../../../../shared/lib/xp-engine/xp-engine';
import { DEFAULT_ALLY_TACTIC } from './ally-tactics';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { ItemUseHandler } from './item-use-handler';
import { learnLevelUpMoves, type LevelUpMoveDeps } from '../progression';
import { StatusEngine } from './status-engine';
import { TurnEngine } from './turn-engine';
import type { DungeonTurnStore } from './dungeon-turn.store';

/**
 * Item level-ups learn moves (Discord report 2026-12-05: a Golden Seed gave
 * a Tentacool five levels and no moves). Tentacool's level-up list
 * (Scarlet/Violet's, #6785), the levels this spec crosses: 4 Acid, 8 Wrap,
 * 20 Screech, 24 Bubble Beam (12's Supersonic is a move it already knows).
 *
 * A Golden Seed is +5 levels in Explorers of Sky too ("It boosts the
 * Pokémon's level by 5 when eaten"), so the item stays as it is; what was
 * wrong was the learnset step the item path skipped.
 */

const START_MOVES = ['Poison Sting', 'Supersonic', 'Constrict'];

function tentacool(level: number, overrides: Partial<DungeonEntity> = {}): DungeonEntity {
    const stats = createEntityStats('Tentacool', level);
    stats.xp = xpForLevel(level);
    return {
        id: 'player',
        speciesName: 'Tentacool',
        pokemonId: '0072',
        position: { x: 1, y: 1 },
        direction: 'down',
        stats,
        moves: [...START_MOVES],
        isPlayer: true,
        isAlly: false,
        isBoss: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    } as unknown as DungeonEntity;
}

function deps(forget: string | null = null) {
    const logged: LogLine[] = [];
    const asked: string[] = [];
    const appended: string[] = [];
    const tracker = { added: [] as string[], replaced: [] as [string, string][] };
    const value: LevelUpMoveDeps = {
        ppTracker: {
            addMove: (_id, move) => void tracker.added.push(move),
            replaceMove: (_id, forgot, move) => void tracker.replaced.push([forgot, move]),
        },
        addMessage: (key, params) => void logged.push(toLogLine(key, params)),
        promptMoveReplace: (_entity, move) => {
            asked.push(move);
            return Promise.resolve(forget);
        },
        onMoveAppended: entity => void appended.push(entity.moves[entity.moves.length - 1]),
    };
    return { value, logged, asked, appended, tracker };
}

describe('learnLevelUpMoves: the one learnset walk', () => {
    it('learns every level crossed, in order: a free slot takes a move, a full set asks', async () => {
        const body = tentacool(19);
        const d = deps('Supersonic');

        await learnLevelUpMoves(body, 19, 24, d.value);

        expect(body.moves).toEqual(['Poison Sting', 'Bubble Beam', 'Constrict', 'Screech']);
        expect(d.appended).toEqual(['Screech']);
        expect(d.tracker.added).toEqual(['Screech']);
        expect(d.asked).toEqual(['Bubble Beam']);
        expect(d.tracker.replaced).toEqual([['Supersonic', 'Bubble Beam']]);
        expect(d.logged.map(line => line.key)).toEqual([
            'dungeon.log.move.learned',
            'dungeon.log.move.replaced',
        ]);
    });

    it('keeps the four on a declined prompt', async () => {
        const body = tentacool(19);
        const d = deps(null);

        await learnLevelUpMoves(body, 19, 24, d.value);

        expect(body.moves).toEqual([...START_MOVES, 'Screech']);
        expect(d.logged.map(line => line.key)).toEqual([
            'dungeon.log.move.learned',
            'dungeon.log.move.kept',
        ]);
    });

    it('never learns a move it knows, and learns nothing when no level is crossed', async () => {
        const body = tentacool(3, { moves: ['Acid', 'Poison Sting'] } as Partial<DungeonEntity>);
        const d = deps();

        await learnLevelUpMoves(body, 3, 4, d.value);
        await learnLevelUpMoves(body, 4, 4, d.value);

        expect(body.moves).toEqual(['Acid', 'Poison Sting']);
        expect(d.logged).toEqual([]);
    });
});

// ─── the real engine: an item level and an XP level learn the same ───

function makeEngine(body: DungeonEntity, forget: string | null) {
    const store = {
        belly: () => 100,
        currentWeather: () => null,
        inventory: () => [],
        allyTacticFor: () => DEFAULT_ALLY_TACTIC,
        addMessage: vi.fn(),
        syncEntities: vi.fn(),
    };
    const engine = new TurnEngine(
        store as never,
        new EntityGrid(),
        { getTileAt: () => null } as never,
        body as never,
        {} as never,
    );
    (engine as unknown as { running: boolean }).running = true;
    const asked: string[] = [];
    engine.onMoveReplacePrompt = (_entity, move) => {
        asked.push(move);
        return Promise.resolve(forget);
    };
    return { engine, store, asked };
}

function itemHandler(itemKey: string) {
    const inventory = [{ itemKey, count: 1 }];
    const store = {
        inventory: () => inventory,
        downedTeammates: () => [],
        removeFromInventory: () => undefined,
        restoreBelly: () => 0,
        terrainData: () => null,
        markExplored: () => undefined,
    } as unknown as DungeonTurnStore;
    return new ItemUseHandler(store, undefined, new StatusEngine(() => 0.5));
}

describe('a Golden Seed through the real engine', () => {
    it('is +5 levels, as in Explorers of Sky', () => {
        expect(ITEM_REGISTRY['golden_seed'].effect).toEqual({ kind: 'level-change', delta: 5 });
        expect(BALANCE.goldenSeedLevels).toBe(5);
    });

    it('learns the moves of all five levels, keep-4 prompt included', async () => {
        const body = tentacool(19);
        const { engine, store, asked } = makeEngine(body, 'Supersonic');

        // The engine IS the context the player's item use is given.
        await itemHandler('golden_seed').useItem('golden_seed', body, engine);

        expect(body.stats.level).toBe(24);
        expect(body.moves).toEqual(['Poison Sting', 'Bubble Beam', 'Constrict', 'Screech']);
        expect(asked).toEqual(['Bubble Beam']);
        expect(store.addMessage).toHaveBeenCalledWith(
            'dungeon.log.move.learned',
            expect.objectContaining({ move: 'Screech' }),
        );
        expect(store.addMessage).toHaveBeenCalledWith(
            'dungeon.log.move.replaced',
            expect.objectContaining({ forgot: 'Supersonic', move: 'Bubble Beam' }),
        );
        // The new slot arrived unlinked, as an XP level's does.
        expect(engine.getMoveLinks()).toEqual([false, false, false]);
    });

    it('ends with the moves the same levels earned by experience would have taught', async () => {
        const seeded = tentacool(19);
        const earned = tentacool(19);
        const bySeed = makeEngine(seeded, 'Supersonic');
        const byXp = makeEngine(earned, 'Supersonic');

        await itemHandler('golden_seed').useItem('golden_seed', seeded, bySeed.engine);
        for (let i = 0; i < 500 && earned.stats.level < 24; i++) {
            await byXp.engine.awardSharedExperience({ speciesName: 'Tentacruel', level: 40 }, 1);
        }

        // A kill may carry it past 24; nothing is learned again before 28 (Hex).
        expect(earned.stats.level).toBeGreaterThanOrEqual(24);
        expect(earned.stats.level).toBeLessThan(28);
        expect(seeded.moves).toEqual(earned.moves);
        expect(bySeed.asked).toEqual(byXp.asked);
    });

    it('a Joy Seed learns its one level too', async () => {
        const body = tentacool(7);
        const { engine } = makeEngine(body, null);

        await itemHandler('joy_seed').useItem('joy_seed', body, engine);

        expect(body.stats.level).toBe(8);
        expect(body.moves).toEqual([...START_MOVES, 'Wrap']);
        expect(engine.getMoveLinks()).toEqual([false, false, false]);
    });
});

describe('who an item level teaches', () => {
    function hookContext() {
        const calls: [string, number, number][] = [];
        const context = {
            getEntityAt: () => undefined,
            canMoveTo: () => true,
            isWalkable: () => true,
            getTurnNumber: () => 1,
            getPhase: () => 'player',
            addMessage: (_key: string | LogLine, _params?: LogParams) => undefined,
            removeEntity: () => undefined,
            getAllEnemies: () => [],
            warpEntity: () => false,
            learnLevelUpMoves: (entity: DungeonEntity, from: number, to: number) => {
                calls.push([entity.id, from, to]);
                return Promise.resolve();
            },
        } as unknown as TurnEngineContext;
        return { context, calls };
    }

    it('our own ally learns, from the level it ate the seed at', async () => {
        const ally = tentacool(20, { id: 'ally-1', isPlayer: false, isAlly: true } as Partial<DungeonEntity>);
        const { context, calls } = hookContext();

        await itemHandler('golden_seed').useItem('golden_seed', ally, context);

        expect(calls).toEqual([['ally-1', 20, 25]]);
    });

    it("a teammate's body learns on its own client, not here", async () => {
        const peer = tentacool(20, { id: 'peer-1', isRemotePeer: true } as Partial<DungeonEntity>);
        const { context, calls } = hookContext();

        await itemHandler('golden_seed').useItem('golden_seed', peer, context);

        expect(peer.stats.level).toBe(25);
        expect(calls).toEqual([]);
    });

    it('a Doom Seed teaches nothing', async () => {
        const body = tentacool(20);
        const { context, calls } = hookContext();

        await itemHandler('doom_seed').useItem('doom_seed', body, context);

        expect(body.stats.level).toBe(19);
        expect(calls).toEqual([]);
    });

    it('no level-RAISING item goes off on a throw (the host-resolved throw path learns nothing)', () => {
        const raising = Object.values(ITEM_REGISTRY).filter(
            item => item.effect.kind === 'level-change' && item.effect.delta > 0,
        );
        expect(raising.map(item => item.id).sort()).toEqual(['golden_seed', 'joy_seed']);
        for (const item of raising) {
            expect(item.throwable?.applyEffectOnHit, item.id).toBeFalsy();
        }
    });
});

// ─── under the first-clear cap: banked levels teach their moves too ───

/**
 * A Tentacool whose REAL level is `real`, fighting capped at `cap` (doc 02
 * §3.1): the body's stats and level are the cap's, the XP the real one's.
 * Until 2026-12-07 a level banked this way taught nothing, and its moves
 * waited for the relearner in town at its price (Discord pass dec7).
 */
function cappedTentacool(real: number, cap: number): DungeonEntity {
    const body = tentacool(cap);
    body.stats.xp = xpForLevel(real);
    body.stats.levelCap = cap;
    return body;
}

describe('a capped body learns the moves of the levels it banks', () => {
    it('a Golden Seed: five banked levels, the same moves as uncapped, the body still at the cap', async () => {
        const capped = cappedTentacool(19, 15);
        const free = tentacool(19);
        const cappedRun = makeEngine(capped, 'Supersonic');
        const freeRun = makeEngine(free, 'Supersonic');

        await itemHandler('golden_seed').useItem('golden_seed', capped, cappedRun.engine);
        await itemHandler('golden_seed').useItem('golden_seed', free, freeRun.engine);

        expect(capped.stats.level).toBe(15);
        expect(capped.stats.levelCap).toBe(15);
        expect(capped.moves).toEqual(['Poison Sting', 'Bubble Beam', 'Constrict', 'Screech']);
        expect(capped.moves).toEqual(free.moves);
        expect(cappedRun.asked).toEqual(['Bubble Beam']);
    });

    it('experience: crossing a banked level offers its move', async () => {
        const body = cappedTentacool(19, 15);
        const { engine, store } = makeEngine(body, null);

        for (let i = 0; i < 500 && (body.stats.xp ?? 0) < xpForLevel(20); i++) {
            await engine.awardSharedExperience({ speciesName: 'Tentacruel', level: 40 }, 1);
        }

        expect(body.stats.level).toBe(15);
        expect(body.moves).toContain('Screech');
        expect(store.addMessage).toHaveBeenCalledWith(
            'dungeon.log.exp.level-up-banked',
            expect.objectContaining({ level: 20 }),
        );
        expect(store.addMessage).toHaveBeenCalledWith(
            'dungeon.log.move.learned',
            expect.objectContaining({ move: 'Screech' }),
        );
    });
});
