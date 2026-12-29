import { onTestFinished, vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics. Never re-inline a stub emitter here; see
// `src/testing/phaser.mock.ts` for why an inert one is dangerous.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { AppEvents, EventBus } from '../../../../shared/events';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    TRAP_DEFS,
    TRAP_TEXTURE_LOADS,
    TrapType,
    trapBandForDl,
    trapBlocksWayOut,
    trapDisplayName,
    trapObjectKey,
    trapPoolForBand,
} from '../../../../shared/config/trap-table';
import { OBJECT_CONFIGS } from '../../../../shared/types/dungeon-object-types';
import { DungeonStateManager } from '../dungeon-state';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { createEntityStats } from './entity-stats-factory';
import { DEFAULT_PMD_STAT_STAGES } from '../../../../shared/lib/pokemon-data';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { PPTracker } from './pp-tracker';
import { StatusEngine, hasStatus } from './status-engine';
import { TileInteractionHandler } from './tile-interaction-handler';
import { TrapEffectHandler } from './trap-effect-handler';
import { TurnEngine } from './turn-engine';
import { EntityGrid } from './entity-grid';
import { Tile, TerrainType } from '../../../../shared/lib/floor-generator';
import type { EntityAction } from './entity-types';
import { pushLog } from '../../../../../testing/log-text';
import { NEUTRAL_LOOT_KEY } from '../../../../shared/lib/items/floor-loot-pool';

/** A floor whose every tile carries a trap (one `f_trap` per tile). */
function trappedFloor(width = 5, height = 5) {
    const tiles = [];
    for (let x = 0; x < width; x++) {
        const column = [];
        for (let y = 0; y < height; y++) {
            column.push({
                terrain_flags: { terrain_type: 1, f_in_monster_house: false },
                spawn_or_visibility_flags: { f_trap: true, f_item: false, f_stairs: false },
            });
        }
        tiles.push(column);
    }
    return tiles as never;
}

function entity(overrides: Partial<DungeonEntity> = {}): DungeonEntity {
    const stats = createEntityStats('Pikachu', 20);
    return {
        id: 'e1',
        speciesName: 'Pikachu',
        pokemonId: '0025',
        position: { x: 1, y: 1 },
        direction: 'down',
        stats,
        moves: ['Thunder Shock', 'Quick Attack'],
        isPlayer: false,
        isAlly: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    } as DungeonEntity;
}

/** A bag that behaves like the store's, without the signal store. */
function fakeStore(inventory: { itemKey: string; count: number; sticky?: boolean }[] = []) {
    return {
        inventory: () => inventory,
        dropRandomItem: (canDrop: (itemKey: string) => boolean = () => true) => {
            const at = inventory.findIndex(slot => canDrop(slot.itemKey));
            return at < 0 ? null : inventory.splice(at, 1)[0].itemKey;
        },
        // One unit of the first eligible slot (the real store picks a random
        // one; `grimy-trap.spec.ts` covers it over the real bag).
        convertRandomItem: (toItemKey: string, canConvert: (itemKey: string) => boolean = () => true) => {
            const victim = inventory.find(
                i => i.itemKey !== toItemKey && i.count > 0 && canConvert(i.itemKey),
            );
            if (!victim) return null;
            victim.count -= 1;
            if (victim.count === 0) inventory.splice(inventory.indexOf(victim), 1);
            const pile = inventory.find(i => i.itemKey === toItemKey);
            if (pile) pile.count += 1;
            else inventory.push({ itemKey: toItemKey, count: 1 });
            return victim.itemKey;
        },
        // The Sticky Trap's roll spans the bag AND the stepper's held item
        // (doc 30 §1.4), so the handler asks for the candidate SLOTS and
        // sticks one by index rather than asking the bag to pick.
        stickableSlots: () =>
            inventory.flatMap((slot, index) => (!slot.sticky && slot.count > 0 ? [index] : [])),
        makeInventorySlotSticky: (index: number) => {
            const victim = inventory[index];
            if (!victim || victim.sticky) return null;
            victim.sticky = true;
            return victim.itemKey;
        },
        depleteBelly: () => undefined,
    };
}

function harness(
    options: {
        inventory?: { itemKey: string; count: number }[];
        ppTracker?: PPTracker;
    } = {},
) {
    const messages: string[] = [];
    const store = fakeStore(options.inventory ?? []);
    const handler = new TrapEffectHandler(
        store as never,
        new StatusEngine(() => 0.5),
        options.ppTracker,
    );
    const context = {
        addMessage: pushLog(messages),
    } as unknown as TurnEngineContext;
    return { handler, context, messages, store };
}

describe('trap table (doc 30 §1.2)', () => {
    it('lays the ~20 EoS traps, the Wonder Tile, and no invented Hunger trap', () => {
        const types = TRAP_DEFS.map(def => def.type);
        expect(types.length).toBeGreaterThanOrEqual(20);
        expect(types).toContain(TrapType.WonderTile);
        expect(types.join(' ')).not.toMatch(/Hunger/);
        // Every canon trap the doc's audit row listed as missing
        for (const type of [
            TrapType.Mud,
            TrapType.Grimy,
            TrapType.Summon,
            TrapType.Pitfall,
            TrapType.Gust,
            TrapType.Slumber,
            TrapType.Slow,
            TrapType.Seal,
            TrapType.SelfDestruct,
            TrapType.Explosion,
            TrapType.PpZero,
            TrapType.Chestnut,
            TrapType.Pokemon,
            TrapType.Random,
            TrapType.Sticky,
            TrapType.Trigger,
            // The last one the audit row listed as missing (doc 30 §1.2).
            TrapType.Grudge,
        ]) {
            expect(types).toContain(type);
        }
    });

    it('is the single source of the sprites: every row is loadable and drawable', () => {
        for (const def of TRAP_DEFS) {
            expect(TRAP_TEXTURE_LOADS.some(load => load.key === def.texture)).toBe(true);
            const config = OBJECT_CONFIGS[trapObjectKey(def.type)];
            expect(config?.baseTexture).toBe(def.texture);
        }
    });

    it('weights by difficulty band, and every band can lay something', () => {
        for (const band of ['early', 'mid', 'late'] as const) {
            expect(trapPoolForBand(band).length).toBeGreaterThan(0);
        }
        const early = trapPoolForBand('early');
        const late = trapPoolForBand('late');
        // Explosion is a late-game trap: absent early, present deep
        expect(early).not.toContain(TrapType.Explosion);
        expect(late).toContain(TrapType.Explosion);
        expect(trapBandForDl(1, BALANCE.trapBandMidDl, BALANCE.trapBandLateDl)).toBe('early');
        expect(trapBandForDl(BALANCE.trapBandMidDl, BALANCE.trapBandMidDl, BALANCE.trapBandLateDl)).toBe('mid');
        expect(trapBandForDl(BALANCE.trapBandLateDl, BALANCE.trapBandMidDl, BALANCE.trapBandLateDl)).toBe('late');
    });
});

describe('trap effects (doc 30 §1.2)', () => {
    beforeEach(() => setGameplayRng(() => 0.5));
    afterEach(() => resetGameplayRng());

    it('Mud knocks a stage off one combat stat', () => {
        const { handler, context, messages } = harness();
        const victim = entity();
        handler.applyTrapEffect(TrapType.Mud, victim, context);
        const stages = victim.stats.statStages;
        const lowered = (['atk', 'def', 'spAtk', 'spDef'] as const).filter(
            key => stages[key] < DEFAULT_PMD_STAT_STAGES[key],
        );
        expect(lowered).toHaveLength(1);
        expect(messages.join(' ')).toMatch(/fell/i);
    });

    it('Slow drops a travel-speed level', () => {
        const { handler, context } = harness();
        const victim = entity();
        victim.stats.travelSpeed = 2;
        handler.applyTrapEffect(TrapType.Slow, victim, context);
        expect(victim.stats.travelSpeed).toBe(1);
    });

    it('Slumber puts the stepper to sleep', () => {
        const { handler, context } = harness();
        const victim = entity();
        handler.applyTrapEffect(TrapType.Slumber, victim, context);
        expect(hasStatus(victim, 'sleep')).toBe(true);
    });

    it('Grimy turns a bag food item into Grimy Food', () => {
        const inventory = [{ itemKey: 'apple_red', count: 1 }];
        const { handler, context, messages } = harness({ inventory });
        handler.applyTrapEffect(TrapType.Grimy, entity({ isPlayer: true }), context);
        expect(inventory.map(i => i.itemKey)).toEqual(['grimy_food']);
        expect(messages.join(' ')).toMatch(/Apple turned into Grimy Food/);
    });

    it('Grimy never spoils a seed, berry, drink or orb (EoS: food only)', () => {
        const inventory = [
            { itemKey: 'oran_berry', count: 3 },
            { itemKey: 'reviver_seed', count: 1 },
            { itemKey: 'elixir', count: 2 },
            { itemKey: 'escape_orb', count: 1 },
        ];
        const before = structuredClone(inventory);
        const { handler, context, messages } = harness({ inventory });
        handler.applyTrapEffect(TrapType.Grimy, entity({ isPlayer: true }), context);
        expect(inventory).toEqual(before);
        expect(messages.join(' ')).toMatch(/Nothing in the bag to spoil/);
    });

    it.each([
        [0, 1],
        [0.5, 2],
        [0.99, 3],
    ])(`Grimy spoils 1 to BALANCE.grimyTrapMaxItems food items (draw %s → %s)`, (draw, spoiled) => {
        expect(BALANCE.grimyTrapMaxItems).toBe(3);
        setGameplayRng(() => draw);
        const inventory = [
            { itemKey: 'apple_red', count: 5 },
            { itemKey: 'oran_berry', count: 5 },
        ];
        const { handler, context, messages } = harness({ inventory });
        handler.applyTrapEffect(TrapType.Grimy, entity({ isPlayer: true }), context);
        expect(inventory).toEqual([
            { itemKey: 'apple_red', count: 5 - spoiled },
            { itemKey: 'oran_berry', count: 5 },
            { itemKey: 'grimy_food', count: spoiled },
        ]);
        expect(messages.filter(m => /Grimy Food/.test(m))).toHaveLength(spoiled);
    });

    it('Grimy stops early when the bag runs out of food', () => {
        setGameplayRng(() => 0.99); // rolls 3
        const inventory = [
            { itemKey: 'fire_gummi', count: 1 },
            { itemKey: 'sitrus_berry', count: 2 },
        ];
        const { handler, context, messages } = harness({ inventory });
        handler.applyTrapEffect(TrapType.Grimy, entity({ isPlayer: true }), context);
        expect(inventory).toEqual([
            { itemKey: 'sitrus_berry', count: 2 },
            { itemKey: 'grimy_food', count: 1 },
        ]);
        expect(messages.join(' ')).toMatch(/Fire Gummi turned into Grimy Food/);
        expect(messages.join(' ')).not.toMatch(/Nothing in the bag/);
    });

    it('Sticky sticks a bag item', () => {
        const inventory: { itemKey: string; count: number; sticky?: boolean }[] = [
            { itemKey: 'apple', count: 1 },
        ];
        const { handler, context } = harness({ inventory });
        handler.applyTrapEffect(TrapType.Sticky, entity({ isPlayer: true }), context);
        expect(inventory[0].sticky).toBe(true);
    });

    it('Seal shuts one move, and never the same one twice', () => {
        const { handler, context } = harness();
        const victim = entity();
        handler.applyTrapEffect(TrapType.Seal, victim, context);
        handler.applyTrapEffect(TrapType.Seal, victim, context);
        expect(victim.stats.sealedMoves).toHaveLength(2);
        expect(new Set(victim.stats.sealedMoves)).toEqual(new Set(victim.moves));
        // A third has nothing left to take
        handler.applyTrapEffect(TrapType.Seal, victim, context);
        expect(victim.stats.sealedMoves).toHaveLength(2);
    });

    it('Seal does nothing to a Pokémon whose bag item stops one (Shadow Veil, doc 88 §8 EX-6b)', () => {
        const { handler, context } = harness();
        const victim = entity();
        victim.stats.exclusiveGrant = { mechanics: ['shadow_veil'] };
        handler.applyTrapEffect(TrapType.Seal, victim, context);
        expect(victim.stats.sealedMoves).toBeUndefined();
    });

    it('PP-Zero empties exactly one move', () => {
        const ppTracker = new PPTracker();
        const victim = entity();
        ppTracker.initEntity(victim.id, victim.moves);
        const { handler, context } = harness({ ppTracker });
        handler.applyTrapEffect(TrapType.PpZero, victim, context);
        const slots = ppTracker.getMoveSlotsForEntity(victim.id)!;
        expect(slots.filter(slot => slot.currentPp === 0)).toHaveLength(1);
    });

    it('Chestnut is flat; the blasts bite a share of the victim’s own HP', () => {
        const { handler, context } = harness();
        const victim = entity();
        expect(handler.applyTrapEffect(TrapType.Chestnut, victim, context).damage).toBe(
            BALANCE.trapChestnutDamage,
        );
        expect(handler.applyTrapEffect(TrapType.SelfDestruct, victim, context).blast).toEqual({
            radius: BALANCE.trapSelfDestructRadius,
            fraction: BALANCE.trapSelfDestructHpFraction,
            min: BALANCE.trapBlastMinDamage,
        });
        // 5×5 is radius 2, 3×3 is radius 1 — the shape the doc asked for
        expect(handler.applyTrapEffect(TrapType.Explosion, victim, context).blast).toEqual({
            radius: BALANCE.trapExplosionRadius,
            fraction: BALANCE.trapExplosionHpFraction,
            min: BALANCE.trapBlastMinDamage,
        });
        expect(BALANCE.trapExplosionRadius).toBe(2);
        expect(BALANCE.trapSelfDestructRadius).toBe(1);
        // Never a flat number: a flat blast one-shots a level-5 starter and
        // is pocket change to a level-60 one
        expect(BALANCE.trapExplosionHpFraction).toBeLessThan(1);
    });

    it('Summon asks for 1–3 enemies, Pokémon trap asks for the floor items', () => {
        const { handler, context } = harness();
        const victim = entity();
        const summon = handler.applyTrapEffect(TrapType.Summon, victim, context).summon!;
        expect(summon.count).toBeGreaterThanOrEqual(BALANCE.trapSummonMin);
        expect(summon.count).toBeLessThanOrEqual(BALANCE.trapSummonMax);
        expect(summon.fromItems).toBeFalsy();
        expect(handler.applyTrapEffect(TrapType.Pokemon, victim, context).summon?.fromItems).toBe(
            true,
        );
    });

    it('Warp and Gust both displace; Pitfall drops; Trigger rings', () => {
        const { handler, context } = harness();
        const victim = entity();
        expect(handler.applyTrapEffect(TrapType.Warp, victim, context).warp).toBe(true);
        expect(handler.applyTrapEffect(TrapType.Gust, victim, context).warp).toBe(true);
        expect(handler.applyTrapEffect(TrapType.Pitfall, victim, context).pitfall).toBe(true);
        expect(handler.applyTrapEffect(TrapType.Trigger, victim, context).alarm).toBe(true);
    });

    it('the table marks as way-blocking exactly the traps whose effect displaces the stepper', () => {
        // `displaces` is what the floor generator reads to keep the way to the
        // stairs clear (floor-reachability.ts, player report 2026-12-03), so
        // it has to agree with what springing the trap actually does. Random
        // is the one row decided by hand: it can fire a Warp or a Gust.
        const { handler, context } = harness();
        for (const def of TRAP_DEFS) {
            if (def.type === TrapType.Random) continue;
            const result = handler.applyTrapEffect(def.type, entity(), context);
            expect(trapBlocksWayOut(def.type), def.type).toBe(!!result.warp);
        }
        expect(trapBlocksWayOut(TrapType.Random)).toBe(true);
        expect(trapBlocksWayOut(TrapType.Warp)).toBe(true);
        // An id no row claims is treated as the dangerous kind.
        expect(trapBlocksWayOut('No Such Trap')).toBe(true);
    });

    it('Grudge touches the stepper not at all — it names a SIDE for the engine', () => {
        // The handler has no board, so this is the whole of its job. What the
        // named side then costs is `grudge-trap.spec.ts`.
        const { handler, context, messages } = harness();
        const victim = entity();
        const before = JSON.stringify(victim.stats);
        expect(handler.applyTrapEffect(TrapType.Grudge, victim, context).grudge).toBe(
            BALANCE.grudgeTrapRelativeToStepper ? 'stepperFoes' : 'foes',
        );
        expect(JSON.stringify(victim.stats)).toBe(before);
        expect(messages.join(' ')).toMatch(/grudge/i);
    });

    it('Wonder Tile wipes every stat change the stepper is carrying', () => {
        const { handler, context } = harness();
        const victim = entity();
        victim.stats.statStages.atk = 14;
        victim.stats.statStages.def = 6;
        victim.stats.travelSpeed = 2;
        handler.applyTrapEffect(TrapType.WonderTile, victim, context);
        expect(victim.stats.statStages).toEqual(DEFAULT_PMD_STAT_STAGES);
        expect(victim.stats.travelSpeed).toBe(1);
    });

    it('Wonder Tile leaves Time Tripper: it is the body, not a change to undo (Discord #bugs, 2026-12-10)', () => {
        const { handler, context } = harness();
        const victim = entity();
        victim.stats.iq = 950;
        victim.stats.iqGroup = 'I';
        victim.stats.travelSpeed = 3;
        handler.applyTrapEffect(TrapType.WonderTile, victim, context);
        expect(victim.stats.travelSpeed).toBe(2);
        expect(victim.stats.travelSpeedChanges).toBeUndefined();
    });

    /**
     * The owner's rule (doc 07 §5): a Wonder Tile resets status conditions
     * too, except the ones EoS only lets an ITEM clear. Until 2026-09-20 it
     * was stat-only — you stepped on one asleep and walked off it asleep.
     */
    it('Wonder Tile shakes off the timed statuses and leaves the item-only ones', () => {
        const { handler, context, messages } = harness();
        const victim = entity();
        victim.statuses = [
            { type: 'badPoison', turnsLeft: -1 },
            { type: 'sleep', turnsLeft: 5 },
            { type: 'confusion', turnsLeft: 3 },
            { type: 'leechSeed', turnsLeft: -1, data: { sourceId: 'e2' } },
            { type: 'reflect', turnsLeft: 6 },
        ];
        handler.applyTrapEffect(TrapType.WonderTile, victim, context);

        expect(victim.statuses.map(s => s.type)).toEqual([
            'badPoison',
            'leechSeed',
            'reflect',
        ]);
        expect(messages.some(m => /woke up/i.test(m))).toBe(true);
        expect(messages.some(m => /confusion/i.test(m))).toBe(true);
        expect(messages.some(m => /poison/i.test(m))).toBe(false);
    });

    it('Wonder Tile fires for an enemy the same way it fires for the leader', () => {
        const { handler, context } = harness();
        const foe = entity({ isPlayer: false });
        foe.statuses = [{ type: 'paralysis', turnsLeft: 4 }];
        foe.stats.statStages.atk = 4;
        handler.applyTrapEffect(TrapType.WonderTile, foe, context);
        expect(foe.statuses).toEqual([]);
        expect(foe.stats.statStages.atk).toBe(DEFAULT_PMD_STAT_STAGES.atk);
    });

    /**
     * Whose bag a Trip Trap empties. Before 2026-09-20 it was always the
     * LEADER's, whoever tripped — an enemy across the room took a slot out
     * of your Treasure Bag and scattered it at its own feet.
     */
    describe('Trip Trap ownership', () => {
        it('takes a bag item off the leader and hands it to the caller to scatter', () => {
            const { handler, context, messages, store } = harness({
                inventory: [{ itemKey: 'oran_berry', count: 3 }],
            });
            const leader = entity({ isPlayer: true, speciesName: 'Charmander' });
            const result = handler.applyTrapEffect(TrapType.Trip, leader, context);
            expect(result.droppedItemKey).toBe('oran_berry');
            expect(store.inventory()).toHaveLength(0);
            expect(messages.join(' ')).toMatch(/tripped and dropped/i);
        });

        it('leaves an item that gives a form where it is, in the bag and in a hand (doc 109)', () => {
            const { handler, context, store } = harness({ inventory: [{ itemKey: 'red_orb', count: 1 }] });
            const trip = (body: ReturnType<typeof entity>) => handler.applyTrapEffect(TrapType.Trip, body, context).droppedItemKey;
            expect(trip(entity({ isPlayer: true }))).toBeUndefined();
            expect(store.inventory()).toEqual([{ itemKey: 'red_orb', count: 1 }]);
            const ally = entity({ id: 'ally-1', isAlly: true, speciesName: 'Dialga' });
            ally.heldItem = 'adamant_crystal';
            expect(trip(ally)).toBeUndefined();
            expect(ally.heldItem).toBe('adamant_crystal');
        });

        it('never touches the leader bag when something ELSE trips', () => {
            const { handler, context, messages, store } = harness({
                inventory: [{ itemKey: 'reviver_seed', count: 1 }],
            });
            const foe = entity({ id: 'enemy-1', speciesName: 'Rattata' });
            const result = handler.applyTrapEffect(TrapType.Trip, foe, context);
            expect(result.droppedItemKey).toBeUndefined();
            expect(store.inventory()).toEqual([{ itemKey: 'reviver_seed', count: 1 }]);
            expect(messages).toEqual(['Rattata tripped!']);
        });

        it('shakes a held item loose from the mob that tripped (EoS)', () => {
            const { handler, context, messages, store } = harness({
                inventory: [{ itemKey: 'reviver_seed', count: 1 }],
            });
            const foe = entity({ id: 'enemy-1', speciesName: 'Rattata' });
            foe.heldItem = 'oran_berry';
            const result = handler.applyTrapEffect(TrapType.Trip, foe, context);
            expect(result.droppedItemKey).toBe('oran_berry');
            expect(foe.heldItem).toBeNull();
            expect(store.inventory()).toEqual([{ itemKey: 'reviver_seed', count: 1 }]);
            expect(messages.join(' ')).toMatch(/Rattata tripped and dropped/i);
        });

        /**
         * #5850: the ally's hand is a roster slot, so its drop is announced
         * the way a take is, or the roster hands the item back next floor
         * while the copy lies on this one. A mob's hand and the leader's bag
         * are not roster slots, and a Sticky Hold drop never happens.
         */
        it('announces an ally’s dropped held item as ITEM_TAKEN, and nobody else’s', () => {
            const { handler, context } = harness({ inventory: [{ itemKey: 'apple', count: 1 }] });
            const emit = vi.spyOn(EventBus, 'emit');
            const takes = () => emit.mock.calls.filter(([event]) => event === AppEvents.ITEM_TAKEN);
            try {
                const ally = entity({ id: 'ally-1', isAlly: true, speciesName: 'Bulbasaur' });
                ally.heldItem = 'defense_scarf';
                handler.applyTrapEffect(TrapType.Trip, ally, context);
                expect(takes()).toEqual([
                    [AppEvents.ITEM_TAKEN, { targetId: 'ally-1', itemKey: 'defense_scarf' }],
                ]);

                emit.mockClear();
                const foe = entity({ id: 'enemy-1', speciesName: 'Rattata' });
                foe.heldItem = 'oran_berry';
                handler.applyTrapEffect(TrapType.Trip, foe, context);
                handler.applyTrapEffect(TrapType.Trip, entity({ isPlayer: true }), context);
                const emptyHanded = entity({ id: 'ally-2', isAlly: true });
                handler.applyTrapEffect(TrapType.Trip, emptyHanded, context);
                expect(takes()).toEqual([]);
            } finally {
                emit.mockRestore();
            }
        });

        it('treats an ally like a mob — only the leader carries the bag', () => {
            const { handler, context, store } = harness({
                inventory: [{ itemKey: 'apple', count: 2 }],
            });
            const ally = entity({ id: 'ally-1', isAlly: true, speciesName: 'Bulbasaur' });
            handler.applyTrapEffect(TrapType.Trip, ally, context);
            expect(store.inventory()).toEqual([{ itemKey: 'apple', count: 2 }]);
        });
    });

    it('Wonder Tile says nothing about statuses when there are none to shake', () => {
        const { handler, context, messages } = harness();
        const victim = entity();
        victim.statuses = [{ type: 'poison', turnsLeft: -1 }];
        handler.applyTrapEffect(TrapType.WonderTile, victim, context);
        expect(victim.statuses.map(s => s.type)).toEqual(['poison']);
        // Only the two stat lines — no phantom "recovered" line
        expect(messages).toHaveLength(2);
    });

    it('Random fires some OTHER trap, deterministically per seed', () => {
        const draws = [0.05, 0.05, 0.05];
        let i = 0;
        setGameplayRng(() => draws[i++ % draws.length]);
        // A teammate: a wild Pokémon springs no trap (`trapEnemiesSpring`).
        const first = harness();
        const firstVictim = entity({ isAlly: true });
        first.handler.applyTrapEffect(TrapType.Random, firstVictim, first.context);

        i = 0;
        const second = harness();
        second.handler.applyTrapEffect(TrapType.Random, entity({ isAlly: true }), second.context);
        expect(second.messages).toEqual(first.messages);
        expect(first.messages[0]).not.toMatch(/Random/);
    });
});

describe('who sets a trap off (doc 30 §1.2)', () => {
    beforeEach(() => setGameplayRng(() => 0.5));
    afterEach(() => resetGameplayRng());

    function floor(trapType: TrapType) {
        const state = new DungeonStateManager();
        state.setTrapSalt(1);
        state.processGenerationResult(trappedFloor(), NEUTRAL_LOOT_KEY);
        state.setTrapAt(2, 2, trapType);
        const store = fakeStore();
        const handler = new TileInteractionHandler(state, store as never);
        const messages: string[] = [];
        const context = {
            addMessage: pushLog(messages),
        } as unknown as TurnEngineContext;
        return { state, handler, context, messages, store };
    }

    it('a wild Pokémon walks over a Slumber trap: no spring, no reveal, no line (EoS)', () => {
        // Explorers of Sky's TryTriggerTrap ignores a stepper of the trap's
        // own team, and a floor's traps are the wild side's (dec7 pass).
        expect(BALANCE.trapEnemiesSpring).toBe(false);
        const { state, handler, context, messages } = floor(TrapType.Slumber);
        const enemy = entity({ id: 'enemy-1', speciesName: 'Zubat' });
        enemy.stats.types = ['Normal'];
        const emit = vi.spyOn(EventBus, 'emit');

        expect(handler.checkTile(enemy, { x: 2, y: 2 }, context)).toEqual({ type: 'none' });
        expect(messages).toEqual([]);
        expect(emit).not.toHaveBeenCalled();
        expect(state.getTileStateAt(2, 2)?.hasTrap).toEqual({ trapType: TrapType.Slumber, revealed: false });
        emit.mockRestore();
    });

    it("a wild Pokémon across the map walks over a Grudge Trap: no curse on the party's PP (dec7 report)", () => {
        const { state, handler, context, messages } = floor(TrapType.Grudge);
        const enemy = entity({ id: 'enemy-1', speciesName: 'Machop' });
        enemy.stats.types = ['Fighting'];
        expect(handler.checkTile(enemy, { x: 2, y: 2 }, context)).toEqual({ type: 'none' });
        expect(messages).toEqual([]);
        expect(state.getTileStateAt(2, 2)?.hasTrap).toEqual({ trapType: TrapType.Grudge, revealed: false });
    });

    it('the party still springs a Grudge Trap', () => {
        const { handler, context } = floor(TrapType.Grudge);
        const ally = entity({ id: 'ally-1', isAlly: true, speciesName: 'Machop' });
        ally.stats.types = ['Fighting'];
        expect(handler.checkTile(ally, { x: 2, y: 2 }, context)).toEqual({ type: 'trap', trapType: TrapType.Grudge, hiddenTrap: true });
    });

    it('with trapEnemiesSpring on, an enemy that steps on a Slumber trap falls asleep', () => {
        const knobs = BALANCE as unknown as { trapEnemiesSpring: boolean };
        knobs.trapEnemiesSpring = true;
        onTestFinished(() => {
            knobs.trapEnemiesSpring = false;
        });
        const { handler, context, messages, store } = floor(TrapType.Slumber);
        const enemy = entity({ id: 'enemy-1', speciesName: 'Zubat' });
        // Grounded species: a floater would sail over a ground trap, and
        // Slumber gas is not a ground trap anyway
        enemy.stats.types = ['Normal'];

        const result = handler.checkTile(enemy, { x: 2, y: 2 }, context);
        expect(result.type).toBe('trap');
        expect(result.trapType).toBe(TrapType.Slumber);

        const effects = new TrapEffectHandler(store as never, new StatusEngine(() => 0.5));
        effects.applyTrapEffect(result.trapType!, enemy, context);
        expect(hasStatus(enemy, 'sleep')).toBe(true);
        expect(messages.join(' ')).toMatch(/Slumber Trap/);
    });

    /**
     * The leader walking onto a trap laid next to it (was `e2e/tests/
     * trap-step.spec.ts`, which laid it with `placeTrap` → `setTrapAt`, the
     * same call as here). The log names what sprang, and TRAP_TRIGGERED
     * carries the tile to the scene, which draws the sprite there —
     * `src/app/features/dungeon/scenes/trap-draw.spec.ts` is that half. That the
     * leader's committed step REACHES `checkTile` is the engine-loop block
     * at the bottom of this file.
     */
    it('the leader stepping onto a laid Mud Trap springs it and asks for its sprite', () => {
        const { handler, context, messages, store } = floor(TrapType.Mud);
        const leader = entity({ id: 'player', isPlayer: true, speciesName: 'Charmander' });
        leader.stats.types = ['Fire']; // grounded — nothing to float it over
        const emit = vi.spyOn(EventBus, 'emit');

        const result = handler.checkTile(leader, { x: 2, y: 2 }, context);

        expect(result).toEqual({ type: 'trap', trapType: TrapType.Mud, hiddenTrap: true });
        expect(messages.some(line => /Mud Trap/.test(line))).toBe(true);
        expect(emit).toHaveBeenCalledWith(AppEvents.TRAP_TRIGGERED, {
            x: 2,
            y: 2,
            trapType: TrapType.Mud,
        });
        // …and the effect it names lands on the stepper
        new TrapEffectHandler(store as never, new StatusEngine(() => 0.5)).applyTrapEffect(
            result.trapType!,
            leader,
            context,
        );
        expect(
            (['atk', 'def', 'spAtk', 'spDef'] as const).some(
                key => leader.stats.statStages[key] < DEFAULT_PMD_STAT_STAGES[key],
            ),
        ).toBe(true);
        emit.mockRestore();
    });

    /**
     * Springing a trap does not use it up (owner report 2026-09-22). A
     * `revealed` trap used to return `none` here, which made the first step
     * onto one the only one that ever counted: the Slow Trap you had just
     * set off was safe to stand on, and the ally following you over the
     * party's own path walked through everything the leader had sprung.
     */
    it('re-stepping on a sprung trap sets it off again', () => {
        const { handler, context, store } = floor(TrapType.Slow);
        const walker = entity({ isPlayer: true, speciesName: 'Pikachu' });
        const effects = new TrapEffectHandler(store as never, new StatusEngine(() => 0.5));
        walker.stats.travelSpeed = 2; // Agility'd: two levels to lose

        const first = handler.checkTile(walker, { x: 2, y: 2 }, context);
        expect(first.trapType).toBe(TrapType.Slow);
        effects.applyTrapEffect(first.trapType!, walker, context);
        expect(walker.stats.travelSpeed).toBe(1);

        // Step off, step back on: the trap is visible now, not spent
        const second = handler.checkTile(walker, { x: 2, y: 2 }, context);
        expect(second.trapType).toBe(TrapType.Slow);
        effects.applyTrapEffect(second.trapType!, walker, context);
        expect(walker.stats.travelSpeed).toBe(0.5);
    });

    it('an ally with no trap IQ skill is caught by one the leader already sprang', () => {
        const { state, handler, context, store } = floor(TrapType.Slow);
        const leader = entity({ isPlayer: true, speciesName: 'Pikachu' });
        const ally = entity({ id: 'ally-1', isAlly: true, speciesName: 'Bulbasaur' });
        // No Trap Seer, no Trap Avoider, and grounded — nothing to excuse it
        ally.stats.iq = 0;
        ally.stats.types = ['Grass'];
        const effects = new TrapEffectHandler(store as never, new StatusEngine(() => 0.5));

        handler.checkTile(leader, { x: 2, y: 2 }, context);
        expect(state.getTrapLocations().find(t => t.x === 2 && t.y === 2)?.revealed).toBe(true);

        const result = handler.checkTile(ally, { x: 2, y: 2 }, context);
        expect(result.trapType).toBe(TrapType.Slow);
        effects.applyTrapEffect(result.trapType!, ally, context);
        expect(ally.stats.travelSpeed).toBe(0.5);
    });

    it('Trap Buster still gets its roll, and smashing takes the trap away', () => {
        const { state, handler, context, messages } = floor(TrapType.Slow);
        const buster = entity({ id: 'ally-1', isAlly: true, speciesName: 'Lucario' });
        buster.stats.iq = 500;
        buster.stats.iqGroup = 'A'; // Trap Buster (ABFH, 420)
        const emit = vi.spyOn(EventBus, 'emit');
        setGameplayRng(() => 0.01); // inside TRAP_BUSTER_CHANCE

        expect(handler.checkTile(buster, { x: 2, y: 2 }, context).type).toBe('none');
        expect(messages.join(' ')).toMatch(/smashed/i);
        // Smashed for good: the tile is empty, so the next step over it —
        // by anyone — finds nothing to spring.
        expect(state.getTrapLocations().some(t => t.x === 2 && t.y === 2)).toBe(false);
        expect(emit).toHaveBeenCalledWith(
            AppEvents.TRAP_DESTROYED,
            expect.objectContaining({ x: 2, y: 2, trapType: TrapType.Slow }),
        );
        const walker = entity({ isPlayer: true });
        expect(handler.checkTile(walker, { x: 2, y: 2 }, context).type).toBe('none');
        emit.mockRestore();
    });

    it('a failed Trap Buster roll leaves the trap to fire as normal', () => {
        const { handler, context } = floor(TrapType.Slow);
        const buster = entity({ id: 'ally-2', isAlly: true, speciesName: 'Lucario' });
        buster.stats.iq = 500;
        buster.stats.iqGroup = 'A';
        setGameplayRng(() => 0.99); // outside TRAP_BUSTER_CHANCE

        expect(handler.checkTile(buster, { x: 2, y: 2 }, context).trapType).toBe(TrapType.Slow);
    });

    it('says the reveal lines once, not on every step over the tile', () => {
        // The trap fires every time; "sensed"/"floated over" are NEWS, and
        // news said every turn is log spam.
        const { handler, context, messages } = floor(TrapType.Trip);
        const floater = entity({ id: 'ally-2', isAlly: true, speciesName: 'Zubat' });
        floater.stats.types = ['Poison', 'Flying'];

        handler.checkTile(floater, { x: 2, y: 2 }, context);
        handler.checkTile(floater, { x: 2, y: 2 }, context);

        expect(messages.filter(line => /floated over/i.test(line))).toHaveLength(1);
    });

    it('a revealed-but-unsprung trap asks the scene to DRAW it', () => {
        const { handler, context } = floor(TrapType.Mud);
        const seer = entity({ id: 'ally-1', isAlly: true });
        seer.stats.iq = 600;
        seer.stats.iqGroup = 'B'; // Trap Seer (BDG, 600)
        const emit = vi.spyOn(EventBus, 'emit');

        const result = handler.checkTile(seer, { x: 2, y: 2 }, context);

        expect(result.type).toBe('none');
        expect(emit).toHaveBeenCalledWith(
            AppEvents.TRAP_REVEALED,
            expect.objectContaining({ x: 2, y: 2, trapType: TrapType.Mud }),
        );
        emit.mockRestore();
    });

    it('a floater sails over a GROUND trap and reveals it instead', () => {
        const { handler, context, messages } = floor(TrapType.Trip);
        const floater = entity({ id: 'ally-2', isAlly: true, speciesName: 'Zubat' });
        floater.stats.types = ['Poison', 'Flying'];
        const emit = vi.spyOn(EventBus, 'emit');

        const result = handler.checkTile(floater, { x: 2, y: 2 }, context);

        expect(result.type).toBe('none');
        expect(messages.join(' ')).toMatch(/floated over/i);
        expect(emit).toHaveBeenCalledWith(AppEvents.TRAP_REVEALED, expect.anything());
        emit.mockRestore();
    });

    it('a floater still trips a gas trap — only GROUND traps are skipped', () => {
        const { handler, context } = floor(TrapType.Slumber);
        const floater = entity({ id: 'ally-3', isAlly: true, speciesName: 'Zubat' });
        floater.stats.types = ['Poison', 'Flying'];
        expect(handler.checkTile(floater, { x: 2, y: 2 }, context).type).toBe('trap');
    });

    it('a Wonder Tile is visible from the start and never consumed', () => {
        const { handler, context } = floor(TrapType.WonderTile);
        // Laid revealed: it is scenery, not an ambush
        const state = new DungeonStateManager();
        state.setTrapSalt(7, [TrapType.WonderTile]);
        state.processGenerationResult(trappedFloor(), NEUTRAL_LOOT_KEY);
        expect(state.getTrapLocations().every(trap => trap.revealed)).toBe(true);

        const walker = entity({ isPlayer: true });
        expect(handler.checkTile(walker, { x: 2, y: 2 }, context).trapType).toBe(
            TrapType.WonderTile,
        );
        // Stepping on it again does the same thing — it is never used up
        expect(handler.checkTile(walker, { x: 2, y: 2 }, context).trapType).toBe(
            TrapType.WonderTile,
        );
    });

    it('names what it sprang the way the log prints it', () => {
        expect(trapDisplayName(TrapType.Slumber)).toBe('Slumber Trap');
        expect(trapDisplayName(TrapType.WonderTile)).toBe('Wonder Tile');
    });
});

/**
 * The same trap through the real run loop (was `e2e/tests/trap-step.spec.ts`,
 * whose point was that the trap fires from the tile handler on a COMMITTED
 * step, not from a synthetic call). The leader's prompt answers one move onto
 * the laid tile, exactly the action `DungeonPlayer.startMovement` publishes
 * off a keypress (`confusion.spec.ts` pins that half); everything after it —
 * commit, `checkTile`, `resolveTrap` — is the engine's own movement branch.
 */
describe('a committed leader step springs the trap underfoot (engine loop)', () => {
    afterEach(() => vi.restoreAllMocks());

    /** A 6×3 corridor, row 1 walkable, one Mud Trap laid at (2,1). */
    function corridor() {
        const tiles: Tile[][] = [];
        for (let x = 0; x < 6; x++) {
            tiles[x] = [];
            for (let y = 0; y < 3; y++) {
                const tile = new Tile();
                tile.terrain_flags.terrain_type =
                    y === 1 ? TerrainType.TERRAIN_NORMAL : TerrainType.TERRAIN_WALL;
                tile.room_index = 0xff;
                tiles[x][y] = tile;
            }
        }
        const state = new DungeonStateManager();
        state.processGenerationResult(tiles, NEUTRAL_LOOT_KEY);
        // What `DungeonScene.placeDebugTrap` (the e2e's `placeTrap`) does
        state.setTrapAt(2, 1, TrapType.Mud);
        return state;
    }

    it('logs what sprang, draws it, and the Mud lands on the leader', async () => {
        let turns = 0;
        const messages: string[] = [];
        const store = {
            dungeonActive: () => turns < 1,
            turnNumber: () => turns,
            advanceTurn: () => {
                turns++;
            },
            floorNumber: () => 1,
            belly: () => 100,
            depleteBelly: vi.fn(),
            currentWeather: () => null,
            tickWeather: vi.fn(() => null),
            inventory: () => [],
            setMaxBelly: vi.fn(),
            markExplored: vi.fn(),
            setMinimapPois: vi.fn(),
            syncEntities: vi.fn(),
            setPhase: vi.fn(),
            terrainData: () => null,
            addMessage: pushLog(messages),
        };
        const leader = {
            id: 'player',
            speciesName: 'Charmander',
            pokemonId: '0004',
            position: { x: 1, y: 1 },
            direction: 'right' as const,
            stats: createEntityStats('Charmander', 10),
            moves: ['Scratch'],
            isPlayer: true,
            isAlly: false,
            statuses: [] as { type: string; turnsLeft: number }[],
            setConfusionRedirect: vi.fn(),
            waitForAction: () =>
                Promise.resolve<EntityAction>({
                    type: 'move',
                    direction: 'right',
                    targetPosition: { x: 2, y: 1 },
                }),
            executeAction: () => Promise.resolve(),
            tickIdleWait: () => false,
            lockInput: vi.fn(),
        };
        const grid = new EntityGrid();
        grid.add(leader as never);
        const engine = new TurnEngine(
            store as never,
            grid,
            { getTileAt: (_x: number, y: number) => ({ type: y === 1 ? 2 : 0, roomIndex: 0xff }) } as never,
            leader as never,
            corridor() as never,
        );
        vi.spyOn(engine as unknown as { yieldFrame(): Promise<void> }, 'yieldFrame')
            .mockResolvedValue();
        vi.spyOn(engine as unknown as { delayMs(ms: number): Promise<void> }, 'delayMs')
            .mockResolvedValue();
        const emit = vi.spyOn(EventBus, 'emit');

        await engine.run();

        expect(leader.position).toEqual({ x: 2, y: 1 });
        expect(messages.some(line => /Mud Trap/.test(line))).toBe(true);
        expect(emit).toHaveBeenCalledWith(AppEvents.TRAP_TRIGGERED, {
            x: 2,
            y: 1,
            trapType: TrapType.Mud,
        });
        expect(
            (['atk', 'def', 'spAtk', 'spDef'] as const).some(
                key => leader.stats.statStages[key] < DEFAULT_PMD_STAT_STAGES[key],
            ),
        ).toBe(true);
    });
});
