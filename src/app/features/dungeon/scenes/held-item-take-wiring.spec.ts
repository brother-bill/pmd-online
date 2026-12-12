import { describe, expect, it, vi } from 'vitest';

import { DungeonScene } from './dungeon.scene';
import { AppEvents, EventBus, type EventMap } from '../../../shared/events';
import { parseFloorIntent } from '../../multiplayer/lib/parse';
import { TrapType } from '../../../shared/config/trap-table';
import { DungeonStateManager } from '../lib/dungeon-state';
import { EntityGrid } from '../lib/turn-system/entity-grid';
import { createEntityStats } from '../lib/turn-system/entity-stats-factory';
import type { DungeonEntity } from '../lib/turn-system/entity-types';
import { TurnEngine } from '../lib/turn-system/turn-engine';
import { NEUTRAL_LOOT_KEY } from '../../../shared/lib/items/floor-loot-pool';

/**
 * Take (ticket #3111), the scene half of `take-held-item.spec.ts`, driven
 * through the prototype over a stand-in as `run-entrants-wiring.spec.ts`
 * does.
 *
 * Two things have to hold. The emptied held slot is SAVED the moment the
 * engine raises `ITEM_TAKEN`: the item is in the bag now, and a roster entry
 * still naming it would hand it out again on every floor rebuild and
 * collapse. And a take reaches a co-op round as a plain `wait`, never a new
 * peer cue an older host would drop unacknowledged.
 */

type Handlers = Map<string, (data: unknown) => void>;

function standIn(over: Record<string, unknown> = {}) {
    const handlers: Handlers = new Map();
    const updateRosterEntry = vi.fn(async () => undefined);
    const submitIntent = vi.fn();
    const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
        // The developer gate, shut: a player's floor.
        debugTools: { canUseDevTools: () => false, isOn: () => false },
        onBus: (event: string, fn: (data: unknown) => void) => void handlers.set(event, fn),
        events: { on: () => undefined, once: () => undefined },
        input: { keyboard: undefined },
        saveService: { updateRosterEntry },
        session: { selfId: 'me', isActive: () => true },
        floorSync: { submitIntent, isAtStairsShared: () => false },
        leaderEntry: { id: 'leader-doc', heldItem: 'power_band', heldItemSticky: false },
        allyRoster: new Map([['ally-1', { id: 'ally-1' }]]),
        playerAdapter: { stats: { travelSpeed: 1 } },
        run: { isDojo: () => false },
        ...over,
    }) as unknown as DungeonScene;
    const proto = DungeonScene.prototype as unknown as Record<string, (this: DungeonScene, ...args: unknown[]) => unknown>;
    proto['setupEventHandlers'].call(scene);
    const fire = <K extends keyof EventMap>(event: K, data: EventMap[K]) => {
        const handler = handlers.get(event);
        expect(handler, `${event} has no handler`).toBeDefined();
        handler!(data);
    };
    const mirror = (action: { type: string }) => proto['mirrorActionToParty'].call(scene, action);
    return { scene, fire, mirror, updateRosterEntry, submitIntent };
}

describe('Take, in the dungeon scene (ticket #3111)', () => {
    it('saves the leader’s emptied slot, and clones leaderEntry rather than mutating it', () => {
        const { scene, fire, updateRosterEntry, submitIntent } = standIn();
        const before = (scene as unknown as { leaderEntry: object }).leaderEntry;

        fire(AppEvents.ITEM_TAKEN, { targetId: 'player', itemKey: 'power_band' });

        expect(updateRosterEntry).toHaveBeenCalledExactlyOnceWith('leader-doc', {
            heldItem: null,
            heldItemSticky: false,
        });
        const after = (scene as unknown as { leaderEntry: object }).leaderEntry;
        expect(after).not.toBe(before);
        expect(after).toEqual({ id: 'leader-doc', heldItem: null, heldItemSticky: false });
        expect(before).toEqual({ id: 'leader-doc', heldItem: 'power_band', heldItemSticky: false });
        // Nothing on the wire: the action already went out as a wait
        expect(submitIntent).not.toHaveBeenCalled();
    });

    it('saves an ally’s emptied slot under its roster id', () => {
        const { fire, updateRosterEntry } = standIn();

        fire(AppEvents.ITEM_TAKEN, { targetId: 'ally-1', itemKey: 'defense_scarf' });

        expect(updateRosterEntry).toHaveBeenCalledExactlyOnceWith('ally-1', {
            heldItem: null,
            heldItemSticky: false,
        });
    });

    it('writes nothing for a holder that is not on this player’s roster', () => {
        const { fire, updateRosterEntry } = standIn();
        fire(AppEvents.ITEM_TAKEN, { targetId: 'stranger', itemKey: 'defense_scarf' });
        expect(updateRosterEntry).not.toHaveBeenCalled();
    });

    it('writes nothing in a dojo bout, whose entrants are copies (doc 25 §5)', () => {
        const { scene, fire, updateRosterEntry } = standIn({ run: { isDojo: () => true } });

        fire(AppEvents.ITEM_TAKEN, { targetId: 'ally-1', itemKey: 'defense_scarf' });
        fire(AppEvents.ITEM_TAKEN, { targetId: 'player', itemKey: 'power_band' });

        expect(updateRosterEntry).not.toHaveBeenCalled();
        // The bout's own copy of the leader still lets go of the item
        expect((scene as unknown as { leaderEntry: object }).leaderEntry).toEqual({
            id: 'leader-doc',
            heldItem: null,
            heldItemSticky: false,
        });
    });

    it('mirrors a take to the party as exactly one wait', () => {
        const { mirror, submitIntent } = standIn();

        mirror({ type: 'takeItem' });

        expect(submitIntent).toHaveBeenCalledExactlyOnceWith({ kind: 'wait', spd: 1 });
    });

    it('sends nothing outside a party session', () => {
        const { mirror, submitIntent } = standIn({ session: { selfId: 'me', isActive: () => false } });
        mirror({ type: 'takeItem' });
        expect(submitIntent).not.toHaveBeenCalled();
    });

    it('uses a wire shape every host already parses', () => {
        expect(parseFloorIntent({ kind: 'wait', spd: 1 })).toEqual({ kind: 'wait', spd: 1 });
    });
});

/**
 * The Trip Trap dupe (#5850, in-game report 2026-12-06): a partner walked
 * over a Trip Trap holding an item, dropped it, and still kept it. The trap
 * emptied the live ally's hand and the engine scattered the item, but no
 * `ITEM_TAKEN` went out, so the roster entry still named it and the next
 * floor rebuild or reload handed it back while the copy on the floor could
 * be picked up. This runs the real engine's trap resolution into the real
 * scene listener over the real bus.
 */
describe('Trip Trap, an ally’s held item (#5850)', () => {
    function blankFloor(size = 5) {
        return Array.from({ length: size }, () =>
            Array.from({ length: size }, () => ({
                terrain_flags: { terrain_type: 1, f_in_monster_house: false },
                spawn_or_visibility_flags: { f_trap: false, f_item: false, f_stairs: false },
            })),
        ) as never;
    }

    function tripAlly(over: Partial<DungeonEntity> = {}) {
        const handlers: Handlers = new Map();
        const updateRosterEntry = vi.fn(async () => undefined);
        const scene = Object.assign(Object.create(DungeonScene.prototype) as object, {
            debugTools: { canUseDevTools: () => false, isOn: () => false },
            onBus: (event: string, fn: (data: unknown) => void) => void handlers.set(event, fn),
            events: { on: () => undefined, once: () => undefined },
            input: { keyboard: undefined },
            saveService: { updateRosterEntry },
            leaderEntry: { id: 'leader-doc', heldItem: null, heldItemSticky: false },
            allyRoster: new Map([['ally-1', { id: 'ally-1', heldItem: 'defense_scarf' }]]),
            playerAdapter: { id: 'player', stats: { travelSpeed: 1 } },
            run: { isDojo: () => false },
        }) as unknown as DungeonScene;
        (DungeonScene.prototype as unknown as Record<string, (this: DungeonScene) => void>)[
            'setupEventHandlers'
        ].call(scene);

        const state = new DungeonStateManager();
        state.processGenerationResult(blankFloor(), NEUTRAL_LOOT_KEY);
        const inventory: { itemKey: string; count: number }[] = [];
        const store = {
            inventory: () => inventory,
            dropRandomItem: () => inventory.shift()?.itemKey ?? null,
            addMessage: () => undefined,
            syncEntities: vi.fn(),
            setEndReason: vi.fn(),
            endDungeon: vi.fn(),
        };
        const leader = {
            id: 'player',
            speciesName: 'Pikachu',
            pokemonId: '0025',
            position: { x: 0, y: 0 },
            direction: 'down' as const,
            stats: createEntityStats('Pikachu', 10),
            moves: ['Tackle'],
            isPlayer: true,
            isAlly: false,
            statuses: [],
        };
        const ally = {
            id: 'ally-1',
            speciesName: 'Bulbasaur',
            pokemonId: '0001',
            position: { x: 2, y: 2 },
            direction: 'down' as const,
            stats: createEntityStats('Bulbasaur', 10),
            moves: ['Tackle'],
            isPlayer: false,
            isAlly: true,
            statuses: [],
            heldItem: 'defense_scarf',
            heldItemSticky: false,
            ...over,
        } as unknown as DungeonEntity;
        const grid = new EntityGrid();
        grid.add(ally);
        const engine = new TurnEngine(
            store as never,
            grid,
            { getTileAt: () => null } as never,
            leader as never,
            state,
        );

        // The scene's listener on the real bus, for this test only
        const listener = handlers.get(AppEvents.ITEM_TAKEN)!;
        const taken: EventMap[typeof AppEvents.ITEM_TAKEN][] = [];
        const onTaken = (data: EventMap[typeof AppEvents.ITEM_TAKEN]) => {
            taken.push(data);
            listener(data);
        };
        EventBus.on(AppEvents.ITEM_TAKEN, onTaken);
        const run = async () => {
            try {
                await (
                    engine as unknown as {
                        resolveTrap(entity: DungeonEntity, trapType: string, pos: { x: number; y: number }): Promise<boolean>;
                    }
                ).resolveTrap(ally, TrapType.Trip, { x: 2, y: 2 });
            } finally {
                EventBus.off(AppEvents.ITEM_TAKEN, onTaken);
            }
        };
        return { run, ally, state, inventory, taken, updateRosterEntry };
    }

    it('clears the roster entry, and exactly one copy is left: the one on the floor', async () => {
        const { run, ally, state, inventory, taken, updateRosterEntry } = tripAlly();

        await run();

        expect(ally.heldItem).toBeNull();
        expect(taken).toEqual([{ targetId: 'ally-1', itemKey: 'defense_scarf' }]);
        expect(updateRosterEntry).toHaveBeenCalledExactlyOnceWith('ally-1', {
            heldItem: null,
            heldItemSticky: false,
        });
        expect(state.getItemLocations()).toEqual([{ x: 2, y: 2, itemKey: 'defense_scarf', count: 1 }]);
        expect(inventory).toEqual([]);
    });

    it('a stuck item stays in the hand and on the roster', async () => {
        const { run, ally, state, taken, updateRosterEntry } = tripAlly({ heldItemSticky: true });

        await run();

        expect(ally.heldItem).toBe('defense_scarf');
        expect(taken).toEqual([]);
        expect(updateRosterEntry).not.toHaveBeenCalled();
        expect(state.getItemLocations()).toEqual([]);
    });
});
