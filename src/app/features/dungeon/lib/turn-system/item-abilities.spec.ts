import { vi } from 'vitest';

// EventBus wraps a Phaser emitter and the real bundle cannot boot under jsdom.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppEvents, EventBus, type EventMap } from '../../../../shared/events';
import { BALANCE } from '../../../../shared/config/balance.config';
import { getItemDef } from '../../../../shared/config/item-registry';
import { PMD_ABILITY_EFFECTS } from '../../../../shared/lib/pokemon-data/pmd-ability-effects';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { toLogLine, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';
import { DungeonStateManager } from '../dungeon-state';
import { CombatResolver } from './combat-resolver';
import { createEntityStats } from './entity-stats-factory';
import { EntityGrid } from './entity-grid';
import type { DungeonEntity, EntityAction, TurnEngineContext } from './entity-types';
import { abilityTheftRefusal } from './held-item-take';
import { ItemUseHandler } from './item-use-handler';
import type { DungeonTurnStore } from './dungeon-turn.store';
import { TurnEngine } from './turn-engine';

/**
 * Finding and taking items (#6486, part 13): Honey Gather's Nectar as a
 * floor begins, Ball Fetch bringing a missed throw back, and Magician and
 * Pickpocket moving a held item between foes through the turn engine's one
 * door (`takeItemByAbility`), with Sticky Hold, Unburden and the party rule.
 */

type Side = 'player' | 'ally' | 'foe';

function body(id: string, species: string, x: number, side: Side, ability = 'Synchronize', heldItem: string | null = null): DungeonEntity {
    const stats = createEntityStats(species, 20);
    stats.ability = ability;
    delete stats.secondAbility;
    stats.maxHp = 500;
    stats.hp = 500;
    return {
        id,
        pokemonId: '0000',
        speciesName: species,
        position: { x, y: 5 },
        direction: side === 'foe' ? 'left' : 'right',
        stats,
        moves: ['Tackle'],
        statuses: [],
        heldItem,
        isPlayer: side === 'player',
        isAlly: side === 'ally',
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
    };
}

/** A real TurnEngine over a plain floor, with `others` on the grid beside the leader. */
function makeEngine(leader: DungeonEntity, others: DungeonEntity[] = []) {
    const state = new DungeonStateManager();
    const grid = new EntityGrid();
    grid.add(leader);
    for (const other of others) grid.add(other);
    const logged: LogLine[] = [];
    const store = {
        addMessage: (key: string | LogLine, params?: LogParams) => void logged.push(toLogLine(key, params)),
        syncEntities: vi.fn(),
    };
    const engine = new TurnEngine(store as never, grid, { getTileAt: () => ({ type: 2 }) } as never, leader as never, state);
    const keys = () => logged.map(line => line.key);
    return { engine, state, logged, keys };
}

/** Every event of `name` raised during a describe's tests (call it in the describe's body). */
function listen<K extends keyof EventMap>(name: K): EventMap[K][] {
    const seen: EventMap[K][] = [];
    const on = (data: EventMap[K]) => void seen.push(data);
    beforeEach(() => void EventBus.on(name, on));
    afterEach(() => {
        EventBus.off(name, on);
        seen.length = 0;
    });
    return seen;
}

afterEach(() => resetGameplayRng());

describe('Honey Gather: a Nectar as a floor begins', () => {
    const given = listen(AppEvents.ITEM_GIVEN);
    const enterFloor = (engine: TurnEngine) => (engine as unknown as { applyFloorEntryPickup(): void }).applyFloorEntryPickup();

    it('the row reads the tuned chance and a registry item', () => {
        const row = PMD_ABILITY_EFFECTS['Honey Gather'];
        expect(row.mechanic).toEqual({ kind: 'floorEntryFind', item: 'nectar', chance: BALANCE.abilities.honeyGatherChance });
        expect(getItemDef('nectar')?.name).toBe('Nectar');
        expect(createEntityStats('Combee', 5).ability).toBe('Honey Gather');
    });

    it('an empty-handed teammate finds one under the chance, holds it, and the roster hears of it', () => {
        setGameplayRng(() => BALANCE.abilities.honeyGatherChance - 0.01);
        const ally = body('ally-1', 'Combee', 2, 'ally', 'Honey Gather');
        const { engine, keys } = makeEngine(body('player', 'Mew', 1, 'player'), [ally]);
        enterFloor(engine);
        expect(ally.heldItem).toBe('nectar');
        expect(keys()).toContain('dungeon.log.ability.honey-gather');
        expect(given.at(-1)).toMatchObject({ targetId: 'ally-1', itemKey: 'nectar' });
    });

    it('finds nothing at or over the chance', () => {
        setGameplayRng(() => BALANCE.abilities.honeyGatherChance);
        const ally = body('ally-1', 'Combee', 2, 'ally', 'Honey Gather');
        const { engine, keys } = makeEngine(body('player', 'Mew', 1, 'player'), [ally]);
        enterFloor(engine);
        expect(ally.heldItem).toBeNull();
        expect(keys()).not.toContain('dungeon.log.ability.honey-gather');
    });

    it('draws only for an empty-handed holder: full hands, a leader and a body without it draw nothing', () => {
        let draws = 0;
        setGameplayRng(() => (draws++, 0));
        const full = body('ally-1', 'Combee', 2, 'ally', 'Honey Gather', 'oran_berry');
        const plain = body('ally-2', 'Pidgey', 3, 'ally');
        const leader = body('player', 'Combee', 1, 'player', 'Honey Gather');
        const { engine } = makeEngine(leader, [full, plain]);
        enterFloor(engine);
        expect(draws).toBe(0);
        expect(full.heldItem).toBe('oran_berry');
        expect(leader.heldItem).toBeNull();
        expect(plain.heldItem).toBeNull();
    });

    it("never reaches a party member's mirror", () => {
        setGameplayRng(() => 0);
        const mirror = body('peer-1', 'Combee', 2, 'ally', 'Honey Gather');
        mirror.isRemotePeer = true;
        const { engine } = makeEngine(body('player', 'Mew', 1, 'player'), [mirror]);
        enterFloor(engine);
        expect(mirror.heldItem).toBeNull();
    });
});

describe('Ball Fetch: a missed throw comes back', () => {
    const given = listen(AppEvents.ITEM_GIVEN);
    const dropped = listen(AppEvents.ITEM_DROPPED);

    it('reaches the empty-handed holder on the team, once a floor', () => {
        const leader = body('player', 'Mew', 1, 'player');
        const yamper = body('ally-1', 'Yamper', 2, 'ally', 'Ball Fetch');
        const { engine, logged } = makeEngine(leader, [yamper]);
        expect(engine.fetchMissedThrow('gravelerock', leader, { x: 6, y: 5 })).toBe(true);
        expect(yamper.heldItem).toBe('gravelerock');
        expect(yamper.stats.ballFetched).toBe(true);
        expect(logged.at(-1)).toMatchObject({ key: 'dungeon.log.ability.ball-fetch', params: { ability: 'Ball Fetch' } });
        expect(given.at(-1)).toMatchObject({ targetId: 'ally-1', itemKey: 'gravelerock' });

        // Hands empty again (it was taken back), and still once a floor.
        yamper.heldItem = null;
        expect(engine.fetchMissedThrow('gravelerock', leader, { x: 6, y: 5 })).toBe(false);
    });

    it("the thrower's own throw comes back to it first, else to the holder nearest the landing", () => {
        const leader = body('player', 'Yamper', 1, 'player', 'Ball Fetch');
        const far = body('ally-1', 'Yamper', 9, 'ally', 'Ball Fetch');
        const near = body('ally-2', 'Yamper', 4, 'ally', 'Ball Fetch');
        const { engine } = makeEngine(leader, [far, near]);
        expect(engine.fetchMissedThrow('gravelerock', leader, { x: 8, y: 5 })).toBe(true);
        expect(leader.heldItem).toBe('gravelerock');

        const plain = body('player', 'Mew', 1, 'player');
        const other = makeEngine(plain, [body('ally-1', 'Yamper', 9, 'ally', 'Ball Fetch'), near]);
        near.heldItem = null;
        expect(other.engine.fetchMissedThrow('gravelerock', plain, { x: 5, y: 5 })).toBe(true);
        expect(near.heldItem).toBe('gravelerock');
    });

    it("refuses full hands, a wild's throw and a party member's body", () => {
        const leader = body('player', 'Mew', 1, 'player');
        const full = body('ally-1', 'Yamper', 2, 'ally', 'Ball Fetch', 'oran_berry');
        const mirror = body('peer-1', 'Yamper', 3, 'ally', 'Ball Fetch');
        mirror.isRemotePeer = true;
        const wild = body('enemy-0', 'Geodude', 6, 'foe');
        const { engine } = makeEngine(leader, [full, mirror, wild]);
        expect(engine.fetchMissedThrow('gravelerock', leader, { x: 6, y: 5 })).toBe(false);
        expect(full.heldItem).toBe('oran_berry');
        expect(mirror.heldItem).toBeNull();

        const yamper = body('ally-2', 'Yamper', 2, 'ally', 'Ball Fetch');
        const other = makeEngine(leader, [yamper, wild]);
        expect(other.engine.fetchMissedThrow('gravelerock', wild, { x: 6, y: 5 })).toBe(false);
        expect(yamper.heldItem).toBeNull();
    });

    it('the stairs clear the once-a-floor mark; a leader switch keeps it', async () => {
        const { statsAfterRebuild } = await import('./leader-switch');
        const stats = { ...createEntityStats('Yamper', 5), ballFetched: true };
        expect(statsAfterRebuild({ stats } as never).ballFetched).toBeUndefined();
        expect(statsAfterRebuild({ stats, board: {} } as never).ballFetched).toBe(true);
    });

    it("on the thrower's miss path, a fetched item never lands: no drop, no landing line", async () => {
        const inventory = [{ itemKey: 'gravelerock', count: 1 }];
        const store = {
            inventory: () => inventory,
            downedTeammates: () => [],
            removeFromInventory: (key: string) => {
                const entry = inventory.find(i => i.itemKey === key);
                if (entry) entry.count -= 1;
            },
        } as unknown as DungeonTurnStore;
        const placed: unknown[] = [];
        const handler = new ItemUseHandler(store, undefined, undefined, {
            getTileStateAt: () => undefined,
            setItemAt: (...args: unknown[]) => void placed.push(args),
        } as never);
        const logged: LogLine[] = [];
        const fetched: unknown[] = [];
        const context = {
            getEntityAt: () => undefined,
            canMoveTo: () => true,
            isWalkable: () => true,
            getTurnNumber: () => 1,
            getPhase: () => 'player',
            addMessage: (key: string | LogLine, params?: LogParams) => void logged.push(toLogLine(key, params)),
            removeEntity: () => undefined,
            getWeather: () => null,
            getAllEnemies: () => [],
            fetchMissedThrow: (...args: unknown[]) => (fetched.push(args), true),
        } as unknown as TurnEngineContext;
        const thrower = body('player', 'Mew', 5, 'player');
        expect(await handler.throwItem('gravelerock', thrower, context)).toBe(true);
        expect(fetched).toHaveLength(1);
        expect(placed).toEqual([]);
        expect(dropped).toEqual([]);
        expect(inventory[0].count).toBe(0);
        expect(logged.map(line => line.key)).toEqual(['dungeon.log.item.threw']);
    });
});

describe('Magician and Pickpocket: one rule, one door', () => {
    const taken = listen(AppEvents.ITEM_TAKEN);
    const dropped = listen(AppEvents.ITEM_DROPPED);
    const given = listen(AppEvents.ITEM_GIVEN);

    it('a wild thief takes a teammate\'s item: the roster empties the slot, and the stat bonus moves with it', () => {
        const ally = body('ally-1', 'Pidgey', 2, 'ally', 'Synchronize', 'power_band');
        const wild = body('enemy-0', 'Hoopa', 3, 'foe', 'Magician');
        const { engine, logged } = makeEngine(body('player', 'Mew', 1, 'player'), [ally, wild]);
        const allyAtk = ally.stats.atk;
        const wildAtk = wild.stats.atk;
        expect(engine.takeItemByAbility(wild, ally, 'Magician')).toBe(true);
        expect(ally.heldItem).toBeNull();
        expect(wild.heldItem).toBe('power_band');
        expect(ally.stats.atk).toBe(allyAtk - 10);
        expect(wild.stats.atk).toBe(wildAtk + 10);
        expect(logged.at(-1)).toMatchObject({ key: 'dungeon.log.ability.took-item', params: { ability: 'Magician', item: 'Power Band' } });
        expect(taken.at(-1)).toEqual({ targetId: 'ally-1', itemKey: 'power_band' });
    });

    it('a teammate thief takes it back, and the roster saves the full hand', () => {
        const ally = body('ally-1', 'Shroodle', 2, 'ally', 'Pickpocket');
        const wild = body('enemy-0', 'Hoopa', 3, 'foe', 'Magician', 'oran_berry');
        const { engine } = makeEngine(body('player', 'Mew', 1, 'player'), [ally, wild]);
        expect(engine.takeItemByAbility(ally, wild, 'Pickpocket')).toBe(true);
        expect(ally.heldItem).toBe('oran_berry');
        expect(given.at(-1)).toMatchObject({ targetId: 'ally-1', itemKey: 'oran_berry' });
    });

    it('Sticky Hold holds on and says so; a stuck item stays put in silence', () => {
        const anchored = body('ally-1', 'Muk', 2, 'ally', 'Sticky Hold', 'oran_berry');
        const stuck = body('ally-2', 'Pidgey', 4, 'ally', 'Synchronize', 'oran_berry');
        stuck.heldItemSticky = true;
        const wild = body('enemy-0', 'Hoopa', 3, 'foe', 'Magician');
        const { engine, keys } = makeEngine(body('player', 'Mew', 1, 'player'), [anchored, stuck, wild]);
        expect(engine.takeItemByAbility(wild, anchored, 'Magician')).toBe(false);
        expect(keys()).toEqual(['dungeon.log.ability.held-on']);
        expect(engine.takeItemByAbility(wild, stuck, 'Magician')).toBe(false);
        expect(keys()).toEqual(['dungeon.log.ability.held-on']);
        expect(anchored.heldItem).toBe('oran_berry');
        expect(stuck.heldItem).toBe('oran_berry');
        expect(wild.heldItem).toBeNull();
    });

    it('Unburden answers the loss, on the leader too', () => {
        const leader = body('player', 'Drifblim', 1, 'player', 'Unburden', 'oran_berry');
        const wild = body('enemy-0', 'Hoopa', 2, 'foe', 'Magician');
        const { engine, keys } = makeEngine(leader, [wild]);
        const speed = leader.stats.travelSpeed;
        expect(engine.takeItemByAbility(wild, leader, 'Magician')).toBe(true);
        expect(leader.stats.travelSpeed).toBeGreaterThan(speed);
        expect(keys()).toContain('dungeon.log.ability.unburden');
        expect(taken.at(-1)).toEqual({ targetId: 'player', itemKey: 'oran_berry' });
    });

    it("refuses full hands, empty hands, the same side, a party member's body and a puppet's game", () => {
        const base = () => ({
            taker: body('enemy-0', 'Hoopa', 3, 'foe', 'Magician'),
            loser: body('ally-1', 'Pidgey', 2, 'ally', 'Synchronize', 'oran_berry'),
            puppet: false,
            anchored: false,
        });
        expect(abilityTheftRefusal(base())).toBeNull();
        const full = base();
        full.taker.heldItem = 'apple_red';
        expect(abilityTheftRefusal(full)).toBe('taker-holds');
        const empty = base();
        empty.loser.heldItem = null;
        expect(abilityTheftRefusal(empty)).toBe('nothing-held');
        const down = base();
        down.taker.stats.hp = 0;
        expect(abilityTheftRefusal(down)).toBe('taker-down');
        const sameSide = base();
        sameSide.loser = body('enemy-1', 'Pidgey', 2, 'foe', 'Synchronize', 'oran_berry');
        expect(abilityTheftRefusal(sameSide)).toBe('same-side');
        const peer = base();
        peer.loser.isRemotePeer = true;
        expect(abilityTheftRefusal(peer)).toBe('not-ours');
        expect(abilityTheftRefusal({ ...base(), puppet: true })).toBe('not-ours');
        expect(abilityTheftRefusal({ ...base(), anchored: true })).toBe('anchored');
    });

    it('a party floor\'s puppet moves nothing: the floor host decides', () => {
        const ally = body('ally-1', 'Pidgey', 2, 'ally', 'Synchronize', 'oran_berry');
        const wild = body('enemy-0', 'Hoopa', 3, 'foe', 'Magician');
        const { engine } = makeEngine(body('player', 'Mew', 1, 'player'), [ally, wild]);
        engine.puppetEnemyPhase = () => true;
        expect(engine.takeItemByAbility(wild, ally, 'Magician')).toBe(false);
        expect(ally.heldItem).toBe('oran_berry');
    });

    it('a wild thief drops what it took where it faints, on the floor and to the party', () => {
        const wild = body('enemy-0', 'Hoopa', 3, 'foe', 'Magician', 'power_band');
        const { engine, state, keys } = makeEngine(body('player', 'Mew', 1, 'player'), [wild]);
        (engine as unknown as { dropCarriedItem(d: DungeonEntity, at: { x: number; y: number }): void }).dropCarriedItem(wild, { x: 3, y: 5 });
        expect(wild.heldItem).toBeNull();
        expect(state.getItemLocations()).toMatchObject([{ x: 3, y: 5, itemKey: 'power_band' }]);
        expect(dropped).toMatchObject([{ x: 3, y: 5, itemKey: 'power_band' }]);
        expect(keys()).toEqual(['dungeon.log.item.dropped-carried']);
    });

    it("a teammate's held item is never dropped on its faint by this path", () => {
        const ally = body('ally-1', 'Pidgey', 2, 'ally', 'Synchronize', 'oran_berry');
        const { engine, state } = makeEngine(body('player', 'Mew', 1, 'player'), [ally]);
        (engine as unknown as { dropCarriedItem(d: DungeonEntity, at: { x: number; y: number }): void }).dropCarriedItem(ally, { x: 2, y: 5 });
        expect(ally.heldItem).toBe('oran_berry');
        expect(state.getItemLocations()).toEqual([]);
    });
});

describe('Magician and Pickpocket in the strike', () => {
    const PINNED = 0.5;
    beforeEach(() => setGameplayRng(() => PINNED));

    function strike(attacker: DungeonEntity, target: DungeonEntity, moveName: string) {
        const entities = [attacker, target];
        const calls: [string, string, string][] = [];
        const context = {
            getEntityAt: (pos: { x: number; y: number }) => entities.find(e => e.position.x === pos.x && e.position.y === pos.y),
            canMoveTo: () => true,
            isWalkable: () => true,
            getTurnNumber: () => 1,
            getPhase: () => 'player',
            getWeather: () => null,
            addMessage: () => undefined,
            removeEntity: () => undefined,
            getAllAllies: () => entities.filter(e => e.isAlly),
            getAllEnemies: () => entities.filter(e => !e.isAlly && !e.isPlayer),
            getTeamLeader: () => entities.find(e => e.isPlayer),
            getFloorBodies: () => entities.filter(e => e.stats.hp > 0),
            takeItemByAbility: (taker: DungeonEntity, loser: DungeonEntity, ability: string) => {
                calls.push([taker.id, loser.id, ability]);
                return true;
            },
        } as unknown as TurnEngineContext;
        const action: EntityAction = { type: 'attack', moveName, direction: attacker.direction };
        const [result] = CombatResolver.resolve(attacker, action, context);
        return { result, calls };
    }

    it("Magician: the holder's landed hit asks the door to take the target's item, a move or the regular attack", () => {
        const leader = body('player', 'Hoopa', 1, 'player', 'Magician');
        const wild = body('enemy-0', 'Pidgey', 2, 'foe');
        expect(strike(leader, wild, 'Ember').calls).toEqual([['player', 'enemy-0', 'Magician']]);
        expect(strike(leader, body('enemy-1', 'Pidgey', 2, 'foe'), 'Tackle').calls).toEqual([['player', 'enemy-1', 'Magician']]);
    });

    it('Magician: a status move, or a holder without it, asks nothing', () => {
        const leader = body('player', 'Hoopa', 1, 'player', 'Magician');
        expect(strike(leader, body('enemy-0', 'Pidgey', 2, 'foe'), 'Growl').calls).toEqual([]);
        expect(strike(body('player', 'Mew', 1, 'player'), body('enemy-0', 'Pidgey', 2, 'foe'), 'Tackle').calls).toEqual([]);
    });

    it("Pickpocket: a foe's contact hit the holder survives asks the door, the holder as the taker", () => {
        const leader = body('player', 'Mew', 1, 'player');
        const wild = body('enemy-0', 'Shroodle', 2, 'foe', 'Pickpocket');
        expect(strike(leader, wild, 'Tackle').calls).toEqual([['enemy-0', 'player', 'Pickpocket']]);
    });

    it('Pickpocket: a hit without contact asks nothing', () => {
        const leader = body('player', 'Mew', 1, 'player');
        expect(strike(leader, body('enemy-0', 'Shroodle', 2, 'foe', 'Pickpocket'), 'Ember').calls).toEqual([]);
    });
});
