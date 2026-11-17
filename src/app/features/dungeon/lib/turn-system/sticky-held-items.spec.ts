import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package comes from the ONE shared factory (real emitter
// semantics — this spec asserts on emitted events).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { AppEvents, EventBus } from '../../../../shared/events';
import { BALANCE } from '../../../../shared/config/balance.config';
import { TrapType } from '../../../../shared/config/trap-table';
import { createEntityStats } from './entity-stats-factory';
import { DungeonTurnStore } from './dungeon-turn.store';
import { ItemUseHandler } from './item-use-handler';
import { heldTakeRefusal, heldTakeRefusalLogLine } from './held-item-take';
import { StatusEngine } from './status-engine';
import { TrapEffectHandler } from './trap-effect-handler';
import { setGameplayRng } from '../../../../shared/lib/util/rng';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { pushLog } from '../../../../../testing/log-text';

/**
 * Sticky HELD items (doc 30 §1.4, the half G5 left behind).
 *
 * The wiki line "held items never become sticky, although bag items do" is
 * about the bag's own copies; EoS very much glues a worn item on, and until
 * now `heldItem.sticky` was a hard-coded `false` in a dead legacy type. This
 * spec is the contract for the real one: the Sticky Trap can set it, nothing
 * takes the item off while it is set, and a Cleanse Orb clears it.
 *
 * Driven through the REAL store, the REAL trap handler and the REAL item
 * executor, because the whole point is that the producer, every refusal and
 * the cure agree about what "stuck" means.
 */
function member(overrides: Partial<DungeonEntity> = {}): DungeonEntity {
    return {
        id: 'ally-1',
        speciesName: 'Bulbasaur',
        pokemonId: '0001',
        position: { x: 1, y: 1 },
        direction: 'down',
        stats: createEntityStats('Bulbasaur', 10),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: true,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    } as DungeonEntity;
}

function leader(overrides: Partial<DungeonEntity> = {}): DungeonEntity {
    return member({
        id: 'player',
        speciesName: 'Charmander',
        pokemonId: '0004',
        isPlayer: true,
        isAlly: false,
        ...overrides,
    });
}

function makeContext(messages: string[], allies: DungeonEntity[] = []): TurnEngineContext {
    return {
        addMessage: pushLog(messages),
        getAllEnemies: () => [],
        getAllAllies: () => allies,
    } as unknown as TurnEngineContext;
}

/** Collect every HELD_ITEM_STICKY raised while `run` executes. */
function capturedStickyEvents(run: () => void): { targetId: string; sticky: boolean }[] {
    const seen: { targetId: string; sticky: boolean }[] = [];
    const listener = (data: { targetId: string; sticky: boolean }) => void seen.push(data);
    EventBus.on(AppEvents.HELD_ITEM_STICKY, listener);
    try {
        run();
    } finally {
        EventBus.off(AppEvents.HELD_ITEM_STICKY, listener);
    }
    return seen;
}

describe('sticky held items (doc 30 §1.4)', () => {
    let store: InstanceType<typeof DungeonTurnStore>;
    let traps: TrapEffectHandler;
    let items: ItemUseHandler;
    let messages: string[];

    beforeEach(() => {
        TestBed.resetTestingModule();
        TestBed.configureTestingModule({});
        store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        store.setBagCap(16);
        traps = new TrapEffectHandler(store, new StatusEngine(() => 0.5));
        items = new ItemUseHandler(store);
        messages = [];
    });

    // ─── the producer ───

    describe('the Sticky Trap is the producer', () => {
        it('glues an ally’s held item on, and tells the roster about it', () => {
            const ally = member({ heldItem: 'power_band' });
            const context = makeContext(messages);
            // Nothing else is a candidate: an ally carries no bag, so the
            // one-in-one roll can only land on what it is wearing.
            const events = capturedStickyEvents(() =>
                traps.applyTrapEffect(TrapType.Sticky, ally, context),
            );
            expect(ally.heldItemSticky).toBe(true);
            expect(ally.heldItem).toBe('power_band');
            expect(events).toEqual([{ targetId: 'ally-1', sticky: true }]);
            expect(messages.join(' ')).toMatch(/stuck to Bulbasaur/);
        });

        it('leaves an empty-handed ally alone rather than reaching into the bag', () => {
            store.addToInventory('oran_berry', 3);
            const context = makeContext(messages);
            traps.applyTrapEffect(TrapType.Sticky, member(), context);
            // The leader's bag is NOT the ally's to lose — the same rule the
            // Trip Trap learned on 2026-09-20.
            expect(store.inventory().some(i => i.sticky)).toBe(false);
            expect(messages.join(' ')).toMatch(/Nothing happened/);
        });

        it('never touches an enemy’s held item (explicitly out of scope)', () => {
            const wild = member({ id: 'wild-1', isAlly: false, heldItem: 'power_band' });
            const context = makeContext(messages);
            traps.applyTrapEffect(TrapType.Sticky, wild, context);
            expect(wild.heldItemSticky).toBeFalsy();
        });

        it('rolls the leader’s held item against the bag slots, in one draw', () => {
            store.addToInventory('oran_berry', 1);
            store.addToInventory('apple', 1);
            const hero = leader({ heldItem: 'power_band' });
            const context = makeContext(messages);
            // Two clean bag slots + one held slot at weight 1 = three
            // candidates. `randInt(n)` is `floor(rng() * n)`, so 0.99 is the
            // LAST candidate — the held one, since bag slots come first.
            const draws: number[] = [];
            setGameplayRng(() => {
                draws.push(0.99);
                return 0.99;
            });
            traps.applyTrapEffect(TrapType.Sticky, hero, context);
            expect(hero.heldItemSticky).toBe(true);
            expect(store.inventory().some(i => i.sticky)).toBe(false);
            // One draw, whatever it lands on: a Sticky Trap must cost the
            // seeded stream the same amount on every peer (doc 10 §2).
            expect(draws).toHaveLength(1);
        });

        it('lands in the bag when the roll says so, leaving the scarf alone', () => {
            store.addToInventory('oran_berry', 1);
            store.addToInventory('apple', 1);
            const hero = leader({ heldItem: 'power_band' });
            setGameplayRng(() => 0);
            traps.applyTrapEffect(TrapType.Sticky, hero, makeContext(messages));
            expect(hero.heldItemSticky).toBeFalsy();
            expect(store.inventory()[0].sticky).toBe(true);
        });

        it('cannot re-stick what is already stuck (an ally with one item)', () => {
            const ally = member({ heldItem: 'power_band', heldItemSticky: true });
            const context = makeContext(messages);
            traps.applyTrapEffect(TrapType.Sticky, ally, context);
            expect(messages.join(' ')).toMatch(/Nothing happened/);
        });

        it('honours the balance knob: weight 0 is the bag-only behaviour', () => {
            const original = BALANCE.stickyTrapHeldItemWeight;
            (BALANCE as { stickyTrapHeldItemWeight: number }).stickyTrapHeldItemWeight = 0;
            try {
                const ally = member({ heldItem: 'power_band' });
                traps.applyTrapEffect(TrapType.Sticky, ally, makeContext(messages));
                expect(ally.heldItemSticky).toBeFalsy();
            } finally {
                (BALANCE as { stickyTrapHeldItemWeight: number }).stickyTrapHeldItemWeight =
                    original;
            }
        });
    });

    // ─── the refusals ───

    describe('a stuck held item does not come off', () => {
        it('survives a Trip Trap that would otherwise shake it loose', () => {
            const ally = member({ heldItem: 'power_band', heldItemSticky: true });
            const result = traps.applyTrapEffect(TrapType.Trip, ally, makeContext(messages));
            expect(result.droppedItemKey).toBeUndefined();
            expect(ally.heldItem).toBe('power_band');
            expect(messages.join(' ')).toMatch(/tripped!/);
        });

        it('refuses a Take, through the same rule the engine and menu use (ticket #3111)', () => {
            const ally = member({ heldItem: 'power_band', heldItemSticky: true });
            const refusal = heldTakeRefusal({
                heldItem: ally.heldItem,
                sticky: ally.heldItemSticky,
                bagHasRoom: store.hasRoomFor('power_band'),
            });
            expect(refusal).toBe('stuck');
            expect(
                heldTakeRefusalLogLine(refusal!, { name: ally.speciesName, heldItem: ally.heldItem, used: 0, max: 16 }),
            ).toEqual({ key: 'dungeon.log.item.stuck-held', params: { item: 'Power Band', name: 'Bulbasaur' } });
        });

        it('a clean held item still drops to a Trip Trap (the guard is narrow)', () => {
            const ally = member({ heldItem: 'power_band' });
            const result = traps.applyTrapEffect(TrapType.Trip, ally, makeContext(messages));
            expect(result.droppedItemKey).toBe('power_band');
            expect(ally.heldItem).toBeNull();
        });
    });

    // ─── the cure ───

    describe('the Cleanse Orb is the way out', () => {
        it('frees the whole team’s held items as well as the bag', async () => {
            store.addToInventory('oran_berry', 2);
            store.makeRandomItemSticky();
            store.addToInventory('cleanse_orb', 1);
            const ally = member({ heldItem: 'power_band', heldItemSticky: true });
            const hero = leader({ heldItem: 'pierce_band', heldItemSticky: true });
            const context = makeContext(messages, [ally]);

            const seen: { targetId: string; sticky: boolean }[] = [];
            const listener = (d: { targetId: string; sticky: boolean }) => void seen.push(d);
            EventBus.on(AppEvents.HELD_ITEM_STICKY, listener);
            try {
                expect(await items.useItem('cleanse_orb', hero, context)).toBe(true);
            } finally {
                EventBus.off(AppEvents.HELD_ITEM_STICKY, listener);
            }

            expect(hero.heldItemSticky).toBe(false);
            expect(ally.heldItemSticky).toBe(false);
            expect(store.inventory().some(i => i.sticky)).toBe(false);
            // The count the log reports covers both inventories — one orb,
            // one clean sweep.
            expect(messages.join(' ')).toMatch(/3 items came unstuck/);
            expect(seen).toEqual([
                { targetId: 'player', sticky: false },
                { targetId: 'ally-1', sticky: false },
            ]);
        });

        it('is still consumed, and says so, when nothing was stuck', async () => {
            store.addToInventory('cleanse_orb', 1);
            const hero = leader({ heldItem: 'pierce_band' });
            const used = await items.useItem('cleanse_orb', hero, makeContext(messages));
            expect(used).toBe(true);
            expect(messages.join(' ')).toMatch(/nothing was stuck/);
        });

        it('leaves a clean holder’s item exactly where it was', async () => {
            store.addToInventory('cleanse_orb', 1);
            const ally = member({ heldItem: 'power_band' });
            const hero = leader();
            await items.useItem('cleanse_orb', hero, makeContext(messages, [ally]));
            expect(ally.heldItem).toBe('power_band');
            expect(ally.heldItemSticky).toBeFalsy();
        });
    });
});
