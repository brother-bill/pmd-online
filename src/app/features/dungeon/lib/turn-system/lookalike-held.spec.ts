import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom — the ONE shared factory, never a hand-rolled stub.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { mulberry32 } from '@singularity/pmd-contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TurnEngine } from './turn-engine';
import { EnemyAI } from './enemy-ai';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { DungeonTurnStore } from './dungeon-turn.store';
import { isBlinded, yRaySpecsBlind } from './status-engine';
import { workingHeldItem } from './held-item-gate';
import { BALANCE } from '../../../../shared/config/balance.config';
import { LOOKALIKE_LOG } from '../../../../shared/config/lookalike-log.config';
import { PLAIN_SEED_ITEM_ID, minimapHidesFor } from '../../../../shared/config/item-registry';
import { EventBus, AppEvents } from '../../../../shared/events';
import type { EventMap } from '../../../../shared/events/event-types';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * The held lookalikes (doc 06 §3.12, #6643): what the Reviser Seed, the
 * No-Slip Cap and the Y-Ray Specs really do, each read through
 * `heldBonuses` / `workingHeldItem` (`held-item-gate.ts`), so Klutz turns
 * every one of them off.
 *
 * - Reviser Seed: held by an Item Master ally that faints, the revive line,
 *   then it faints again laughing, and the seed becomes a held Plain Seed.
 * - No-Slip Cap: a seeded roll each personal turn glues a bag pile down.
 * - Y-Ray Specs: on the leader they cut the map (the minimap's own spec);
 *   on anyone else they are Blinker.
 */

function body(id: string, at: GridPosition, overrides: Partial<DungeonEntity> = {}): DungeonEntity {
    return {
        id,
        speciesName: 'Bulbasaur',
        pokemonId: '0001',
        position: { ...at },
        direction: 'down',
        stats: createEntityStats('Bulbasaur', 10),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: vi.fn(),
        setConfusionRedirect: () => undefined,
        lockInput: () => undefined,
        warpTo: () => undefined,
        ...overrides,
    } as unknown as DungeonEntity;
}

function withItemMaster<T extends DungeonEntity>(entity: T): T {
    entity.stats = { ...entity.stats, iqSkills: ['Item Master'] };
    return entity;
}

function withKlutz<T extends DungeonEntity>(entity: T): T {
    entity.stats = { ...entity.stats, ability: 'Klutz', secondAbility: undefined };
    return entity;
}

interface Internal {
    processPersonalWorldPhase(): Promise<boolean>;
}

let store: InstanceType<typeof DungeonTurnStore>;

beforeEach(() => {
    TestBed.configureTestingModule({});
    store = TestBed.inject(DungeonTurnStore);
    store.startDungeon();
    store.setBagCap(16);
});

afterEach(() => {
    TestBed.resetTestingModule();
    resetGameplayRng();
});

/** A real engine over the real store: the leader at (1,1) and `allies` beside it. */
function world(allies: DungeonEntity[] = [], bag: string[] = [], leaderOverrides: Partial<DungeonEntity> = {}) {
    for (const key of bag) store.addToInventory(key, 1);
    const grid = new EntityGrid();
    const leader = body('player', { x: 1, y: 1 }, { speciesName: 'Pikachu', isPlayer: true, ...leaderOverrides });
    grid.add(leader);
    for (const ally of allies) grid.add(ally);
    const engine = new TurnEngine(
        store as never,
        grid,
        { getTileAt: () => ({ type: 2, roomIndex: 0 }) } as never,
        leader as never,
        { getStairLocations: () => [], getItemLocations: () => [], getTrapLocations: () => [], getBuriedItemLocations: () => [] } as never,
    );
    vi.spyOn(engine, 'isWalkable').mockImplementation(p => p.x >= 0 && p.x < 6 && p.y >= 0 && p.y < 6);
    (engine as never as { running: boolean }).running = true;
    const given: EventMap[typeof AppEvents.ITEM_GIVEN][] = [];
    const taken: EventMap[typeof AppEvents.ITEM_TAKEN][] = [];
    const onGiven = (d: EventMap[typeof AppEvents.ITEM_GIVEN]) => void given.push(d);
    const onTaken = (d: EventMap[typeof AppEvents.ITEM_TAKEN]) => void taken.push(d);
    EventBus.on(AppEvents.ITEM_GIVEN, onGiven);
    EventBus.on(AppEvents.ITEM_TAKEN, onTaken);
    return {
        engine,
        grid,
        leader,
        given,
        taken,
        tick: () => (engine as unknown as Internal).processPersonalWorldPhase(),
        stop: () => {
            EventBus.off(AppEvents.ITEM_GIVEN, onGiven);
            EventBus.off(AppEvents.ITEM_TAKEN, onTaken);
        },
    };
}

const keys = () => store.messages().map(m => m.key);
const count = (itemKey: string) =>
    store.inventory().filter(i => i.itemKey === itemKey).reduce((n, i) => n + i.count, 0);

// ─── Reviser Seed ───

describe('Reviser Seed: an Item Master ally faints laughing', () => {
    const REVISER = 'reviser_seed';

    it('with Item Master: the revive line, the laugh, and a held Plain Seed; it stays fainted', async () => {
        const ally = withItemMaster(body('ally-1', { x: 2, y: 1 }, { isAlly: true, heldItem: REVISER }));
        // A Reviver Seed in the bag too: the faint is not offered it.
        const w = world([ally], ['reviver_seed']);
        const ask = vi.fn(async () => true);
        const revived = vi.fn();
        w.engine.onConfirmAllyRevive = ask;
        w.engine.onAllyRevived = revived;
        ally.stats.hp = 0;

        await w.engine.defeatEntity(ally);
        w.stop();

        const lookalike = keys().filter(k => k.startsWith('dungeon.log.lookalike.'));
        expect(lookalike).toEqual([
            LOOKALIKE_LOG.reviser.revived,
            LOOKALIKE_LOG.reviser.laughing,
            LOOKALIKE_LOG.reviser.plain,
        ]);
        expect(store.messages()[0]?.params).toMatchObject({ item: 'Reviser Seed' });
        expect(store.messages().find(m => m.key === LOOKALIKE_LOG.reviser.plain)?.params).toMatchObject({
            item: 'Reviser Seed',
            result: 'Plain Seed',
        });
        // Never a real revive: no revive line, HP still 0, off the board.
        expect(keys()).not.toContain('dungeon.log.item.revived');
        expect(ally.stats.hp).toBe(0);
        expect(w.grid.getById(ally.id)).toBeUndefined();
        expect(revived).not.toHaveBeenCalled();
        // The seed in its hand is a Plain Seed now, not stuck, persisted as a new held item.
        expect(ally.heldItem).toBe(PLAIN_SEED_ITEM_ID);
        expect(ally.heldItemSticky).toBe(false);
        expect(w.given).toEqual([{ targetId: 'ally-1', itemKey: PLAIN_SEED_ITEM_ID, returnedItemKey: null }]);
        expect(w.taken).toEqual([]);
        // The bag was not asked about and not spent.
        expect(ask).not.toHaveBeenCalled();
        expect(count('reviver_seed')).toBe(1);
    });

    it('without Item Master: nothing happens to the seed, and the bag is offered as always', async () => {
        const ally = body('ally-1', { x: 2, y: 1 }, { isAlly: true, heldItem: REVISER });
        const w = world([ally], ['reviver_seed']);
        const ask = vi.fn(async () => false);
        w.engine.onConfirmAllyRevive = ask;
        ally.stats.hp = 0;

        await w.engine.defeatEntity(ally);
        w.stop();

        expect(keys().filter(k => k.startsWith('dungeon.log.lookalike.'))).toEqual([]);
        expect(ally.heldItem).toBe(REVISER);
        expect(w.given).toEqual([]);
        expect(ask).toHaveBeenCalledWith(ally);
        expect(count('reviver_seed')).toBe(1);
    });

    it('a stuck seed, or a Klutz holder, does nothing either', async () => {
        const stuck = withItemMaster(body('ally-1', { x: 2, y: 1 }, { isAlly: true, heldItem: REVISER, heldItemSticky: true }));
        const klutz = withKlutz(withItemMaster(body('ally-2', { x: 2, y: 2 }, { isAlly: true, heldItem: REVISER })));
        const w = world([stuck, klutz]);
        for (const ally of [stuck, klutz]) {
            ally.stats.hp = 0;
            await w.engine.defeatEntity(ally);
            expect(ally.heldItem).toBe(REVISER);
        }
        w.stop();
        expect(keys().filter(k => k.startsWith('dungeon.log.lookalike.'))).toEqual([]);
        expect(w.given).toEqual([]);
    });

    it('is never spent as a Reviver Seed: not by the leader’s intercept, not by the bag’s prompt', async () => {
        const ally = body('ally-1', { x: 2, y: 1 }, { isAlly: true });
        const w = world([ally], [REVISER]);
        const ask = vi.fn(async () => true);
        w.engine.onConfirmAllyRevive = ask;

        w.leader.stats.hp = 0;
        expect(w.engine.tryReviverIntercept(w.leader)).toBe(false);

        ally.stats.hp = 0;
        await w.engine.defeatEntity(ally);
        w.stop();

        expect(ask).not.toHaveBeenCalled();
        expect(count(REVISER)).toBe(1);
        expect(ally.stats.hp).toBe(0);
    });
});

// ─── No-Slip Cap ───

describe('No-Slip Cap: bag items turn sticky, on the seeded stream', () => {
    const CAP = 'no_slip_cap';
    const BAG = ['oran_berry', 'apple', 'pecha_berry', 'cheri_berry', 'big_apple', 'blast_seed'];

    /** Every draw the personal tick makes, counted, from `stream`. */
    function counted(stream: () => number) {
        const draws = { n: 0 };
        setGameplayRng(() => {
            draws.n++;
            return stream();
        });
        return draws;
    }

    /** `turns` personal ticks: which pile went sticky on which tick, in order. */
    async function run(seed: number, turns: number, holder: 'leader' | 'ally' = 'leader') {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({});
        store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        store.setBagCap(16);
        const ally = body('ally-1', { x: 2, y: 1 }, { isAlly: true, ...(holder === 'ally' ? { heldItem: CAP } : {}) });
        const w = world([ally], BAG, holder === 'leader' ? { heldItem: CAP } : {});
        setGameplayRng(mulberry32(seed));
        const stuck: string[] = [];
        for (let turn = 0; turn < turns; turn++) {
            const before = store.inventory().filter(i => i.sticky).length;
            await w.tick();
            const after = store.inventory().filter(i => i.sticky);
            if (after.length > before) stuck.push(`${turn}:${after.map(i => i.itemKey).join('+')}`);
        }
        w.stop();
        return stuck;
    }

    it('the same seed glues the same piles down on the same turns, held by the leader or an ally', async () => {
        const first = await run(7, 400);
        const again = await run(7, 400);
        expect(first.length).toBeGreaterThan(0);
        expect(again).toEqual(first);
        // The holder's place on the team changes nothing about the rolls.
        expect(await run(7, 400, 'ally')).toEqual(first);
        // And another seed is another sequence.
        expect(await run(8, 400)).not.toEqual(first);
    });

    it('a roll under the chance sticks one clean pile and says which', async () => {
        const w = world([], BAG, { heldItem: CAP });
        setGameplayRng(() => 0);
        await w.tick();
        w.stop();
        const stuck = store.inventory().filter(i => i.sticky);
        expect(stuck).toHaveLength(1);
        const line = store.messages().find(m => m.key === LOOKALIKE_LOG.sticky);
        expect(line?.params).toMatchObject({ item: expect.any(String) });
    });

    it('sticks one item about every ten turns, the owner\'s own number (2026-12-23)', async () => {
        expect(BALANCE.noSlipCapStickyChancePerTurn).toBe(0.1);
        const w = world([], BAG, { heldItem: CAP });
        setGameplayRng(() => 0.099);
        await w.tick();
        w.stop();
        expect(store.inventory().filter(i => i.sticky)).toHaveLength(1);
    });

    it('a roll at the chance sticks nothing', async () => {
        const w = world([], BAG, { heldItem: CAP });
        setGameplayRng(() => BALANCE.noSlipCapStickyChancePerTurn);
        await w.tick();
        w.stop();
        expect(store.inventory().some(i => i.sticky)).toBe(false);
        expect(keys()).not.toContain(LOOKALIKE_LOG.sticky);
    });

    it('draws nothing at all without a working cap on the team: none held, or a Klutz holder', async () => {
        const plain = world([], BAG);
        const none = counted(() => 0);
        await plain.tick();
        plain.stop();

        TestBed.resetTestingModule();
        TestBed.configureTestingModule({});
        store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        store.setBagCap(16);
        const klutzAlly = withKlutz(body('ally-1', { x: 2, y: 1 }, { isAlly: true, heldItem: CAP }));
        const silenced = world([klutzAlly], BAG);
        const klutz = counted(() => 0);
        await silenced.tick();
        silenced.stop();
        expect(klutz.n).toBe(none.n);
        expect(store.inventory().some(i => i.sticky)).toBe(false);

        TestBed.resetTestingModule();
        TestBed.configureTestingModule({});
        store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        store.setBagCap(16);
        const holder = world([], BAG, { heldItem: CAP });
        const held = counted(() => 0);
        await holder.tick();
        holder.stop();
        // The chance roll and the pile pick: two draws, only with a cap held.
        expect(held.n).toBe(none.n + 2);
    });
});

// ─── Y-Ray Specs ───

describe('Y-Ray Specs: the leader loses the map, anyone else is blinkered', () => {
    const YRAY = 'yray_specs';

    /** An open 7×7 room, (1..7, 1..7). */
    function room(entities: DungeonEntity[]): TurnEngineContext {
        const inside = (p: GridPosition) => p.x >= 1 && p.x <= 7 && p.y >= 1 && p.y <= 7;
        const at = (p: GridPosition) => entities.find(e => e.position.x === p.x && e.position.y === p.y);
        return {
            enemyMovePicker: 'tuned',
            getEntityAt: at,
            canMoveTo: (entity, p) => inside(p) && (!at(p) || at(p) === entity),
            isWalkable: inside,
            getTurnNumber: () => 1,
            getPhase: () => 'enemy',
            getEntitiesById: id => entities.find(e => e.id === id),
            addMessage: () => undefined,
            removeEntity: () => undefined,
        } as TurnEngineContext;
    }

    it('on the leader: the map hides items and foes, and the leader can still see', () => {
        const leader = body('player', { x: 4, y: 4 }, { isPlayer: true, isAlly: true, heldItem: YRAY });
        expect(minimapHidesFor(workingHeldItem(leader))).toEqual(['items', 'foes']);
        expect(yRaySpecsBlind(leader)).toBe(false);
        expect(isBlinded(leader)).toBe(false);
    });

    it('on an ally: Blinker for as long as it holds them, so it walks straight instead of following', () => {
        const leader = body('player', { x: 2, y: 4 }, { isPlayer: true, isAlly: true });
        const ally = body('ally-1', { x: 3, y: 4 }, { isAlly: true, direction: 'down', heldItem: YRAY });
        expect(isBlinded(ally)).toBe(true);
        expect(EnemyAI.decide(ally, room([leader, ally]))).toEqual({
            type: 'move',
            direction: 'down',
            targetPosition: { x: 3, y: 5 },
        });
        // No status was applied: the Blinker is the hand's, and goes with it.
        expect(ally.statuses).toEqual([]);
        ally.heldItem = null;
        expect(isBlinded(ally)).toBe(false);
        // The ally's Specs cut nobody's map.
        expect(minimapHidesFor(workingHeldItem(leader))).toEqual([]);
    });

    it('on a foe too, but never on a Klutz holder or a party peer, who leads a team of its own', () => {
        expect(isBlinded(body('enemy-1', { x: 4, y: 4 }, { heldItem: YRAY }))).toBe(true);
        expect(isBlinded(withKlutz(body('ally-1', { x: 4, y: 4 }, { isAlly: true, heldItem: YRAY })))).toBe(false);
        expect(isBlinded(body('peer-1', { x: 4, y: 4 }, { isAlly: true, isRemotePeer: true, heldItem: YRAY }))).toBe(false);
        expect(isBlinded(body('ally-2', { x: 4, y: 4 }, { isAlly: true, heldItem: 'xray_specs' }))).toBe(false);
    });
});
