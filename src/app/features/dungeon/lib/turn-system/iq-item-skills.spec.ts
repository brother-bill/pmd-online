import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom — the ONE shared factory, never a hand-rolled stub.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, describe, expect, it } from 'vitest';
import { EnemyAI } from './enemy-ai';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { ItemUseHandler, throwCatcher } from './item-use-handler';
import {
    COLLECTOR_BOXES,
    ESCAPIST_HP_FRACTION,
    ITEM_MASTER_HEAL_HP_FRACTION,
    iqEscapistFleeing,
} from './iq-skills';
import { getItemDef } from '../../../../shared/config/item-registry';
import { DEPOSIT_BOXES } from '../../../../shared/config/deposit-box.config';
import { EventBus, AppEvents } from '../../../../shared/events';
import type { EventMap } from '../../../../shared/events/event-types';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { toLogLine, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';
import type { DungeonTurnStore } from './dungeon-turn.store';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * The five IQ skills that unlocked and did nothing until 2026-11-18, each now
 * the closest effect on what the game already has (`iq-skills.ts` header,
 * doc 30 §1.5): Escapist's low-HP retreat, Item Catcher's catch, Item
 * Master's held-item use, Collector's box and Nature Gifter's shared berry.
 * Every case also checks the Pokémon WITHOUT the skill, because "does
 * nothing for anyone else" is half of what each change promises.
 */

function body(id: string, at: GridPosition, overrides: Partial<DungeonEntity> = {}): DungeonEntity {
    return {
        id,
        speciesName: id,
        pokemonId: '0001',
        position: { ...at },
        direction: 'right',
        stats: createEntityStats('Bulbasaur', 20),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    } as DungeonEntity;
}

/** A body that has the skill: the explicit list a teammate mirror carries. */
function withSkill<T extends DungeonEntity>(entity: T, skill: string): T {
    entity.stats = { ...entity.stats, iqSkills: [skill] };
    return entity;
}

afterEach(() => resetGameplayRng());

describe('Escapist — the low-HP retreat', () => {
    it('is on at a quarter HP or less, only for the holder', () => {
        const holder = withSkill(body('ally', { x: 1, y: 1 }, { isAlly: true }), 'Escapist');
        const max = holder.stats.maxHp;
        holder.stats.hp = Math.ceil(max * ESCAPIST_HP_FRACTION);
        expect(iqEscapistFleeing(holder)).toBe(true);
        holder.stats.hp = Math.ceil(max * ESCAPIST_HP_FRACTION) + 1;
        expect(iqEscapistFleeing(holder)).toBe(false);
        const plain = body('other', { x: 1, y: 1 }, { isAlly: true });
        plain.stats.hp = 1;
        expect(iqEscapistFleeing(plain)).toBe(false);
    });

    /** A 12×3 corridor room: leader west, the ally in the middle, a foe east. */
    function board(ally: DungeonEntity, tactic?: string) {
        const leader = body('player', { x: 2, y: 2 }, { isPlayer: true });
        const foe = body('enemy-1', { x: 7, y: 2 }, { speciesName: 'Rattata' });
        const entities = [leader, ally, foe];
        const grid = new EntityGrid();
        for (const e of entities) grid.add(e);
        const isWalkable = (p: GridPosition) => p.x >= 1 && p.x <= 12 && p.y >= 1 && p.y <= 3;
        const context = {
            isWalkable,
            getEntityAt: (p: GridPosition) => grid.getAt(p),
            getEntitiesById: (id: string) => entities.find(e => e.id === id),
            canMoveTo: (e: DungeonEntity, p: GridPosition) => {
                if (!isWalkable(p)) return false;
                const occupant = grid.getAt(p);
                return !occupant || occupant.id === e.id;
            },
            getAllyTactic: () => tactic,
        } as unknown as TurnEngineContext;
        return { context, foe };
    }

    it('a hurt holder backs away from the foe it sees; a hurt ally without it walks back to the leader', () => {
        const runner = withSkill(body('ally-1', { x: 5, y: 2 }, { isAlly: true }), 'Escapist');
        runner.stats.hp = 1;
        const { context } = board(runner);
        const action = EnemyAI.decide(runner, context);
        expect(action.type).toBe('move');
        expect(action.targetPosition!.x).toBeLessThan(5);

        const stayer = body('ally-1', { x: 5, y: 2 }, { isAlly: true });
        stayer.stats.hp = 1;
        const plain = EnemyAI.decide(stayer, board(stayer).context);
        // Without the skill a hurt ally under "together" no longer presses
        // on either (#5608, ally-low-hp.spec.ts): with no heal it stays by
        // the leader, so it walks back toward him rather than away from the
        // foe it sees.
        expect(plain.type).toBe('move');
        expect(plain.targetPosition!.x).toBeLessThan(5);
        expect(plain.targetPosition!.x).toBeGreaterThanOrEqual(3);
    });

    it('"Wait there" still holds an Escapist to its tile', () => {
        const runner = withSkill(body('ally-1', { x: 5, y: 2 }, { isAlly: true }), 'Escapist');
        runner.stats.hp = 1;
        const action = EnemyAI.decide(runner, board(runner, 'wait-there').context);
        expect(action.type === 'move' && action.targetPosition!.x < 5).toBe(false);
    });
});

describe('Item Catcher — a throw at the holder is caught', () => {
    const blast = getItemDef('blast_seed')!;
    const apple = getItemDef('apple_red')!;
    const foe = () => body('enemy-1', { x: 6, y: 5 });

    it('catches a seed it is the first body for; a teammate without it is hit', () => {
        const catcher = withSkill(body('ally-1', { x: 6, y: 5 }, { isAlly: true }), 'Item Catcher');
        expect(throwCatcher(blast, [catcher])).toBe(catcher);
        expect(throwCatcher(blast, [body('ally-2', { x: 6, y: 5 }, { isAlly: true })])).toBeUndefined();
    });

    it('does not catch what already went off on a foe ahead of it', () => {
        const catcher = withSkill(body('ally-1', { x: 7, y: 5 }, { isAlly: true }), 'Item Catcher');
        expect(throwCatcher(blast, [foe(), catcher])).toBeUndefined();
    });

    it('leaves the catch of harmless items as it was, skill or not', () => {
        const plain = body('ally-2', { x: 7, y: 5 }, { isAlly: true });
        expect(throwCatcher(apple, [foe(), plain])).toBe(plain);
        expect(throwCatcher(apple, [foe()])).toBeUndefined();
    });

    it('a Blast Seed thrown at an Item Catcher ally stays in the bag and hurts nobody', async () => {
        const thrower = body('player', { x: 5, y: 5 }, { isPlayer: true });
        const catcher = withSkill(body('ally-1', { x: 7, y: 5 }, { isAlly: true }), 'Item Catcher');
        const hp = catcher.stats.hp;
        const removeFromInventory = vi.fn();
        const store = {
            inventory: () => [{ itemKey: 'blast_seed', count: 1 }],
            downedTeammates: () => [],
            removeFromInventory,
        } as unknown as DungeonTurnStore;
        const handler = new ItemUseHandler(store, undefined, undefined, {
            getTileStateAt: () => undefined,
            setItemAt: () => undefined,
        });
        const logged: LogLine[] = [];
        const context = {
            isWalkable: (p: GridPosition) => p.x >= 0 && p.x < 12,
            getEntityAt: (p: GridPosition) =>
                p.x === catcher.position.x && p.y === catcher.position.y ? catcher : undefined,
            getAllEnemies: () => [],
            addMessage: (key: string | LogLine, params?: LogParams) => void logged.push(toLogLine(key, params)),
        } as unknown as TurnEngineContext;
        expect(await handler.throwItem('blast_seed', thrower, context)).toBe(true);
        expect(catcher.stats.hp).toBe(hp);
        expect(removeFromInventory).not.toHaveBeenCalled();
        expect(logged.map(l => l.key)).toContain('dungeon.log.item.throw-caught');
    });
});

/** An ItemUseHandler over a stub bag, with the allies a context reports. */
function itemWorld(bag: string[], allies: DungeonEntity[]) {
    const counts = new Map(bag.map(key => [key, 1]));
    const store = {
        inventory: () => [...counts].map(([itemKey, count]) => ({ itemKey, count })),
        downedTeammates: () => [],
        removeFromInventory: vi.fn((key: string) => void counts.set(key, (counts.get(key) ?? 0) - 1)),
        restoreBelly: vi.fn((amount: number) => amount),
    } as unknown as DungeonTurnStore;
    const handler = new ItemUseHandler(store);
    const logged: LogLine[] = [];
    const context = {
        getAllAllies: () => allies,
        getEntityAt: () => undefined,
        addMessage: (key: string | LogLine, params?: LogParams) => void logged.push(toLogLine(key, params)),
    } as unknown as TurnEngineContext;
    return { handler, context, logged, count: (key: string) => counts.get(key) ?? 0 };
}

describe('Nature Gifter — the leader’s berry reaches the allies who need it', () => {
    function team(leaderSkill?: string) {
        const leader = body('player', { x: 1, y: 1 }, { isPlayer: true });
        if (leaderSkill) withSkill(leader, leaderSkill);
        leader.stats.hp = 1;
        const hurt = body('ally-1', { x: 2, y: 1 }, { isAlly: true });
        hurt.stats.hp = 1;
        const full = body('ally-2', { x: 3, y: 1 }, { isAlly: true });
        const mirror = body('peer-a', { x: 4, y: 1 }, { isAlly: true, isRemotePeer: true });
        mirror.stats.hp = 1;
        return { leader, hurt, full, mirror };
    }

    it('heals a hurt ally, skips a full one and a teammate’s mirror', async () => {
        const { leader, hurt, full, mirror } = team('Nature Gifter');
        const w = itemWorld(['oran_berry'], [hurt, full, mirror]);
        expect(await w.handler.useItem('oran_berry', leader, w.context)).toBe(true);
        expect(hurt.stats.hp).toBeGreaterThan(1);
        expect(full.stats.hp).toBe(full.stats.maxHp);
        expect(mirror.stats.hp).toBe(1);
        expect(w.count('oran_berry')).toBe(0);
        // One heal line for the leader and one for the ally it reached.
        expect(w.logged.filter(l => l.key === 'dungeon.log.item.heal-hp')).toHaveLength(2);
    });

    it('cures an ally’s condition with the leader’s Pecha Berry', async () => {
        const { leader, hurt } = team('Nature Gifter');
        hurt.statuses = [{ type: 'poison', turnsLeft: 5 }];
        const w = itemWorld(['pecha_berry'], [hurt]);
        const cure = vi.fn((target: DungeonEntity) => (target.statuses = []));
        const layBerryGuard = vi.fn();
        (w.handler as unknown as { statusEngine: unknown }).statusEngine = { cure, layBerryGuard };
        await w.handler.useItem('pecha_berry', leader, w.context);
        expect(cure).toHaveBeenCalledWith(hurt, 'poison', expect.any(Function));
        expect(layBerryGuard).toHaveBeenCalledWith(hurt, 'poisonGuard', expect.any(Function));
    });

    it('keeps a harmful seed the leader’s alone', async () => {
        const { leader, hurt } = team('Nature Gifter');
        const apply = vi.fn(() => true);
        const w = itemWorld(['sleep_seed'], [hurt]);
        (w.handler as unknown as { statusEngine: unknown }).statusEngine = { apply };
        await w.handler.useItem('sleep_seed', leader, w.context);
        expect(apply).toHaveBeenCalledTimes(1);
        expect(apply).toHaveBeenCalledWith(leader, 'sleep', expect.any(Function));
    });

    it('does nothing for the team without the skill', async () => {
        const { leader, hurt } = team();
        const w = itemWorld(['oran_berry'], [hurt]);
        await w.handler.useItem('oran_berry', leader, w.context);
        expect(hurt.stats.hp).toBe(1);
    });
});

describe('Item Master — an ally uses the item it holds', () => {
    function holder(item: string, skill = true): DungeonEntity {
        const ally = body('ally-1', { x: 2, y: 2 }, { isAlly: true, heldItem: item });
        return skill ? withSkill(ally, 'Item Master') : ally;
    }

    it('eats a held Oran Berry at half HP or less, and not above it', async () => {
        const w = itemWorld([], []);
        const ally = holder('oran_berry');
        ally.stats.hp = Math.ceil(ally.stats.maxHp * ITEM_MASTER_HEAL_HP_FRACTION) + 1;
        expect(await w.handler.useHeldItem(ally, w.context)).toBe(false);
        expect(ally.heldItem).toBe('oran_berry');
        ally.stats.hp = Math.ceil(ally.stats.maxHp * ITEM_MASTER_HEAL_HP_FRACTION);
        expect(await w.handler.useHeldItem(ally, w.context)).toBe(true);
        expect(ally.heldItem).toBeNull();
        expect(ally.stats.hp).toBeGreaterThan(Math.ceil(ally.stats.maxHp * ITEM_MASTER_HEAL_HP_FRACTION));
    });

    it('never touches a stuck item, a non-food, the leader, or an ally without the skill', async () => {
        const w = itemWorld([], []);
        const stuck = holder('oran_berry');
        stuck.heldItemSticky = true;
        const band = holder('power_band');
        const plain = holder('oran_berry', false);
        const leader = withSkill(body('player', { x: 1, y: 1 }, { isPlayer: true, heldItem: 'oran_berry' }), 'Item Master');
        for (const who of [stuck, band, plain, leader]) {
            who.stats.hp = 1;
            expect(await w.handler.useHeldItem(who, w.context)).toBe(false);
        }
        expect(plain.heldItem).toBe('oran_berry');
    });

    /** A real engine over a stub store, the ally-revive.spec harness. */
    function engineWith(ally: DungeonEntity) {
        const store = {
            inventory: () => [],
            removeFromInventory: vi.fn(),
            currentWeather: () => null,
            turnNumber: () => 1,
            phase: () => 'enemy',
            addMessage: vi.fn(),
            addDamageTrace: vi.fn(),
            syncEntities: vi.fn(),
            dungeonActive: () => true,
            isMpPuppet: () => false,
        };
        const grid = new EntityGrid();
        const leader = body('player', { x: 2, y: 3 }, { isPlayer: true });
        grid.add(leader);
        grid.add(ally);
        const engine = new TurnEngine(
            store as never,
            grid,
            { getTileAt: () => ({ type: 1, roomIndex: 0 }) } as never,
            leader as never,
            {} as never,
        );
        vi.spyOn(engine, 'isWalkable').mockImplementation(p => p.x >= 0 && p.x < 5 && p.y >= 0 && p.y < 5);
        (engine as never as { running: boolean }).running = true;
        const taken: EventMap[typeof AppEvents.ITEM_TAKEN][] = [];
        const onTaken = (d: EventMap[typeof AppEvents.ITEM_TAKEN]) => void taken.push(d);
        EventBus.on(AppEvents.ITEM_TAKEN, onTaken);
        return {
            engine,
            store,
            leader,
            taken,
            stop: () => EventBus.off(AppEvents.ITEM_TAKEN, onTaken),
            internal: engine as unknown as {
                processEntity(entity: DungeonEntity): Promise<void>;
            },
        };
    }

    it('spends the ally’s turn eating, and persists the emptied hand', async () => {
        const ally = holder('sitrus_berry');
        ally.stats.hp = 1;
        const decide = vi.fn(() => Promise.resolve({ type: 'wait' as const }));
        ally.waitForAction = decide;
        const h = engineWith(ally);
        await h.internal.processEntity(ally);
        h.stop();
        expect(ally.stats.hp).toBeGreaterThan(1);
        expect(ally.heldItem).toBeNull();
        expect(decide).not.toHaveBeenCalled();
        expect(h.taken).toEqual([{ targetId: 'ally-1', itemKey: 'sitrus_berry' }]);
    });

    it('a held Reviver Seed revives the fainted ally without asking or touching the bag', async () => {
        const ally = holder('reviver_seed');
        ally.stats.hp = 0;
        const h = engineWith(ally);
        const ask = vi.fn(async () => true);
        h.engine.onConfirmAllyRevive = ask;
        await h.engine.defeatEntity(ally);
        h.stop();
        expect(ally.stats.hp).toBe(ally.stats.maxHp);
        expect(ally.heldItem).toBeNull();
        expect(ask).not.toHaveBeenCalled();
        expect(h.store.removeFromInventory).not.toHaveBeenCalled();
        expect(h.taken).toEqual([{ targetId: 'ally-1', itemKey: 'reviver_seed' }]);
    });
});

describe('Collector — a KO may leave a tier-1 deposit box', () => {
    function engine(killer: DungeonEntity) {
        const store = {
            inventory: () => [],
            addMessage: vi.fn(),
            syncEntities: vi.fn(),
            dungeonActive: () => true,
            isMpPuppet: () => false,
            currentWeather: () => null,
            turnNumber: () => 1,
        };
        const placed: { x: number; y: number; itemKey: string }[] = [];
        const grid = new EntityGrid();
        grid.add(killer);
        const e = new TurnEngine(
            store as never,
            grid,
            { getTileAt: () => ({ type: 1, roomIndex: 0 }) } as never,
            (killer.isPlayer ? killer : body('player', { x: 0, y: 0 }, { isPlayer: true })) as never,
            {
                getTileStateAt: () => undefined,
                setItemAt: (x: number, y: number, itemKey: string) => void placed.push({ x, y, itemKey }),
            } as never,
        );
        vi.spyOn(e, 'isWalkable').mockReturnValue(true);
        const roll = (e as unknown as { rollCollectorDrop(k: DungeonEntity, at: GridPosition): void })
            .rollCollectorDrop.bind(e);
        return { roll, placed, store };
    }

    it('the box pool is the tier-1 boxes', () => {
        expect([...COLLECTOR_BOXES].sort()).toEqual(
            DEPOSIT_BOXES.filter(box => box.tier === 1).map(box => box.id).sort(),
        );
    });

    it('a lucky roll drops a box on the fallen foe’s tile', () => {
        setGameplayRng(() => 0);
        const holder = withSkill(body('player', { x: 1, y: 1 }, { isPlayer: true }), 'Collector');
        const w = engine(holder);
        const drops: EventMap[typeof AppEvents.ITEM_DROPPED][] = [];
        const onDrop = (d: EventMap[typeof AppEvents.ITEM_DROPPED]) => void drops.push(d);
        EventBus.on(AppEvents.ITEM_DROPPED, onDrop);
        try {
            w.roll(holder, { x: 3, y: 3 });
        } finally {
            EventBus.off(AppEvents.ITEM_DROPPED, onDrop);
        }
        expect(w.placed).toHaveLength(1);
        expect(w.placed[0]).toMatchObject({ x: 3, y: 3 });
        expect(COLLECTOR_BOXES).toContain(w.placed[0].itemKey);
        // The box was never in our bag: no co-op refund pays it back (#6482)
        expect(drops).toHaveLength(1);
        expect(drops[0]).not.toHaveProperty('fromBag');
    });

    it('an unlucky roll, a killer without the skill and a teammate’s mirror drop nothing', () => {
        setGameplayRng(() => 0.99);
        const holder = withSkill(body('player', { x: 1, y: 1 }, { isPlayer: true }), 'Collector');
        const w = engine(holder);
        w.roll(holder, { x: 3, y: 3 });
        setGameplayRng(() => 0);
        w.roll(body('player', { x: 1, y: 1 }, { isPlayer: true }), { x: 3, y: 3 });
        w.roll(withSkill(body('peer-a', { x: 1, y: 1 }, { isAlly: true, isRemotePeer: true }), 'Collector'), { x: 3, y: 3 });
        expect(w.placed).toHaveLength(0);
    });
});
