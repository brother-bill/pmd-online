import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed from the ONE shared factory.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, describe, expect, it } from 'vitest';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import { TrapType } from '../../../../shared/config/trap-table';
import { AppEvents, EventBus } from '../../../../shared/events';
import type { EventMap } from '../../../../shared/events/event-types';
import type { DungeonEntity } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';

/**
 * Where a floor drop came from (#6482, doc 39 §3.1, step 11).
 *
 * A co-op refund for a drop that never reached the floor host pays back
 * only an item that actually left OUR bag, so `ITEM_DROPPED` carries
 * `fromBag` on exactly those drops. The other bag sources are held where
 * their emitters are already tested (the throw and the catch in
 * `thrown-catch.spec.ts`, the full-bag swap in `full-bag-log.spec.ts`, the
 * debug drop in `items-off-stairs.spec.ts`), and so are two drops that
 * never were ours (the Collector's box in `iq-item-skills.spec.ts`, a sold
 * ware in `kecleon-shop.spec.ts`). What is here is the Trip trap, whose one
 * scatter is fed by the leader's bag OR by somebody's hand: the leader's
 * fall is marked, an ally's or a foe's is not.
 */

type Drop = EventMap[typeof AppEvents.ITEM_DROPPED];

const TRAP_AT: GridPosition = { x: 4, y: 2 };

function body(overrides: Partial<DungeonEntity>): DungeonEntity {
    return {
        id: 'player',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { ...TRAP_AT },
        direction: 'down',
        stats: createEntityStats('Pikachu', 10),
        moves: ['Tackle'],
        isPlayer: false,
        isAlly: false,
        statuses: [],
        ...overrides,
    } as DungeonEntity;
}

function tripWorld() {
    const bag = [{ itemKey: 'oran_berry', count: 1 }];
    const store = {
        inventory: () => bag,
        dropRandomItem: vi.fn(() => bag.shift()?.itemKey ?? null),
        addMessage: vi.fn(),
        setEndReason: vi.fn(),
        endDungeon: vi.fn(),
        syncEntities: vi.fn(),
        turnNumber: () => 0,
        phase: () => 'enemy',
        setPhase: () => undefined,
    };
    const leader = body({ isPlayer: true });
    const placed: { x: number; y: number; itemKey: string }[] = [];
    const engine = new TurnEngine(
        store as never,
        new EntityGrid(),
        { getTileAt: () => ({ type: 1, roomIndex: 0 }) } as never,
        leader as never,
        {
            getTileStateAt: () => undefined,
            setItemAt: (x: number, y: number, itemKey: string) => void placed.push({ x, y, itemKey }),
        } as never,
    );
    const drops: Drop[] = [];
    const onDrop = (d: Drop) => void drops.push(d);
    EventBus.on(AppEvents.ITEM_DROPPED, onDrop);
    stops.push(() => EventBus.off(AppEvents.ITEM_DROPPED, onDrop));
    const trip = (who: DungeonEntity) =>
        (
            engine as unknown as {
                resolveTrap(entity: DungeonEntity, trapType: string, pos: GridPosition): Promise<boolean>;
            }
        ).resolveTrap(who, TrapType.Trip, TRAP_AT);
    return { leader, store, placed, drops, trip };
}

const stops: (() => void)[] = [];
afterEach(() => {
    while (stops.length > 0) stops.pop()!();
});

describe('a Trip trap drop says whether it came from our bag', () => {
    it('the leader’s fall empties a bag slot: marked fromBag', async () => {
        const w = tripWorld();
        await w.trip(w.leader);
        expect(w.store.dropRandomItem).toHaveBeenCalledOnce();
        expect(w.placed).toEqual([{ ...TRAP_AT, itemKey: 'oran_berry' }]);
        expect(w.drops).toEqual([{ ...TRAP_AT, itemKey: 'oran_berry', fromBag: true }]);
    });

    it('an ally’s fall drops what it held, not the bag: unmarked', async () => {
        const w = tripWorld();
        const ally = body({ id: 'ally-1', speciesName: 'Bulbasaur', isAlly: true, heldItem: 'defense_scarf' });
        await w.trip(ally);
        expect(w.store.dropRandomItem).not.toHaveBeenCalled();
        expect(w.drops).toHaveLength(1);
        expect(w.drops[0]).toMatchObject({ itemKey: 'defense_scarf' });
        expect(w.drops[0]).not.toHaveProperty('fromBag');
    });

    it('a foe’s fall drops its own held item: unmarked', async () => {
        const w = tripWorld();
        const foe = body({ id: 'enemy-1', speciesName: 'Rattata', heldItem: 'apple' });
        await w.trip(foe);
        expect(w.store.dropRandomItem).not.toHaveBeenCalled();
        expect(w.drops).toHaveLength(1);
        expect(w.drops[0]).toMatchObject({ itemKey: 'apple' });
        expect(w.drops[0]).not.toHaveProperty('fromBag');
    });
});
