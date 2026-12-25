import { vi } from 'vitest';

// EventBus wraps a Phaser emitter and the real bundle cannot boot under jsdom.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { mulberry32 } from '@singularity/pmd-contracts';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { AppEvents, EventBus, type EventMap } from '../../../../shared/events';
import { BALANCE } from '../../../../shared/config/balance.config';
import { getMoveMechanics, getPMDMove } from '../../../../shared/lib/pokemon-data';
import { resetGameplayRng, setGameplayRng } from '../../../../shared/lib/util/rng';
import { toLogLine, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';
import type { StatusType } from '../../../../shared/types/status';
import { DungeonStateManager } from '../dungeon-state';
import { CombatResolver, type CombatResult } from './combat-resolver';
import { EnemyAI } from './enemy-ai';
import { EntityGrid } from './entity-grid';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import { isHelpfulFood, knockOffRefusal } from './held-item-take';
import { getItemDef } from '../../../../shared/config/item-registry';
import { applyCombatSheet, RemotePeerEntity } from './remote-peer-entity';
import { resolvePartyStrike } from './party-strike-resolver';
import { hasStatus, StatusEngine } from './status-engine';
import { TurnEngine } from './turn-engine';

/**
 * Ten moves that ignored items, holds and positions (#7910, owner
 * 2026-12-24): each does what Explorers of Sky does, through the real
 * `CombatResolver` and the real turn engine. An item a move takes is in
 * exactly one place afterwards, on a party floor too.
 */

type Side = 'player' | 'ally' | 'foe';

interface Pile {
    itemKey: string;
    count: number;
}

function body(id: string, species: string, x: number, side: Side, opts: { ability?: string; heldItem?: string | null; y?: number } = {}): DungeonEntity {
    const stats = createEntityStats(species, 20);
    stats.ability = opts.ability ?? 'Synchronize';
    delete stats.secondAbility;
    stats.maxHp = 500;
    stats.hp = 500;
    return {
        id,
        pokemonId: '0000',
        speciesName: species,
        position: { x, y: opts.y ?? 5 },
        direction: side === 'foe' ? 'left' : 'right',
        stats,
        moves: ['Tackle'],
        statuses: [],
        heldItem: opts.heldItem ?? null,
        isPlayer: side === 'player',
        isAlly: side === 'ally',
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        // What the engine asks of a leader as a floor ends.
        ...({ lockInput: () => undefined } as object),
    };
}

/** A real TurnEngine over an open floor; the bag is a plain list of piles. */
function floor(leader: DungeonEntity, others: DungeonEntity[] = [], bag: Pile[] = []) {
    const state = new DungeonStateManager();
    const grid = new EntityGrid();
    grid.add(leader);
    for (const other of others) grid.add(other);
    const logged: LogLine[] = [];
    // Whatever else the engine asks of the store is no part of these moves.
    const store = new Proxy({
        addMessage: (key: string | LogLine, params?: LogParams) => void logged.push(toLogLine(key, params)),
        syncEntities: vi.fn(),
        inventory: () => bag,
        getWeather: () => null,
        weather: () => null,
        turnNumber: () => 1,
        floorNumber: () => 1,
        floorConditions: () => [],
        setOnShopCarpet: () => undefined,
        clientBoxes: () => [],
        addToInventory: (itemKey: string, count = 1) => {
            bag.push({ itemKey, count });
            return true;
        },
        dropRandomItem: (canDrop: (key: string) => boolean = () => true) => {
            const pile = bag.find(p => p.count > 0 && canDrop(p.itemKey));
            if (!pile) return null;
            pile.count -= 1;
            return pile.itemKey;
        },
    }, {
        get: (known, key) => (key in known ? known[key as keyof typeof known] : () => undefined),
    });
    const engine = new TurnEngine(store as never, grid, { getTileAt: () => ({ type: 2 }) } as never, leader as never, state);
    engine.setEnemies(others.filter(o => !o.isAlly && !o.isPlayer) as never);
    return { engine, state, logged, bag, keys: () => logged.map(line => line.key) };
}

const lying = (state: DungeonStateManager) => state.getItemLocations().map(({ x, y, itemKey }) => ({ x, y, itemKey }));

/** One landed use of `moveName` (a low roll hits, a mid one is no critical hit). */
function use(attacker: DungeonEntity, moveName: string, context: TurnEngineContext, opts: { release?: boolean } = {}): CombatResult[] {
    return CombatResolver.resolve(
        attacker,
        { type: 'attack', moveName, direction: attacker.direction, ...(opts.release ? { chargedRelease: true } : {}) },
        context,
    );
}

function lay(target: DungeonEntity, type: StatusType, sourceId?: string): void {
    target.statuses = [...(target.statuses ?? []), { type, turnsLeft: 5, data: sourceId ? { sourceId } : {} }];
}

/** Every event of `name` raised during a describe's tests. */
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

beforeEach(() => setGameplayRng(() => 0.5));
afterEach(() => resetGameplayRng());

describe('Wrap: holds the user as well as the target', () => {
    const pair = () => {
        const user = body('player', 'Ekans', 1, 'player');
        const foe = body('enemy-0', 'Pidgey', 2, 'foe');
        return { user, foe, ...floor(user, [foe]) };
    };

    it('deals no damage, and neither the user nor the target can act', () => {
        const { user, foe, engine } = pair();
        const [result] = use(user, 'Wrap', engine);
        expect(foe.stats.hp).toBe(500);
        expect(result.statusApplied).toEqual(['wrapped']);
        const status = new StatusEngine();
        expect(status.canAct(foe)).toBe(false);
        expect(status.canAct(user)).toBe(false);
    });

    it('both come loose together, after the same number of turns', () => {
        const { user, foe, engine } = pair();
        use(user, 'Wrap', engine);
        const status = (engine as unknown as { statusEngine: StatusEngine }).statusEngine;
        const turns = foe.statuses!.find(s => s.type === 'wrapped')!.turnsLeft;
        expect(turns).toBeGreaterThanOrEqual(2);
        expect(turns).toBeLessThanOrEqual(4);
        for (let turn = 0; turn < turns; turn++) {
            expect(hasStatus(user, 'wrapping')).toBe(true);
            status.tick(foe, undefined, engine as never);
        }
        expect(hasStatus(foe, 'wrapped')).toBe(false);
        expect(hasStatus(user, 'wrapping')).toBe(false);
        expect(status.canAct(user)).toBe(true);
    });

    it('squeezes the target, not the user', () => {
        const { user, foe, engine } = pair();
        use(user, 'Wrap', engine);
        const status = (engine as unknown as { statusEngine: StatusEngine }).statusEngine;
        let squeezed = 0;
        for (let turn = 0; turn < BALANCE.bindEveryTurns; turn++) {
            squeezed += status.tick(foe, undefined, engine as never).damage;
            expect(status.tick(user, undefined, engine as never).damage).toBe(0);
        }
        expect(squeezed).toBeGreaterThan(0);
    });

    it('lets go at once when the other half falls', () => {
        const { user, foe, engine } = pair();
        use(user, 'Wrap', engine);
        foe.stats.hp = 0;
        const status = (engine as unknown as { statusEngine: StatusEngine }).statusEngine;
        expect(status.canAct(user)).toBe(true);
        expect(hasStatus(user, 'wrapping')).toBe(false);
    });

    it('fails on a boss, and holds nobody', () => {
        const { user, foe, engine } = pair();
        foe.isBoss = true;
        use(user, 'Wrap', engine);
        expect(hasStatus(foe, 'wrapped')).toBe(false);
        expect(hasStatus(user, 'wrapping')).toBe(false);
    });

    it('cannot be laid again on a body that has not had a turn since it came loose', () => {
        const { user, foe, engine } = pair();
        use(user, 'Wrap', engine);
        engine.cureStatusOnEntity(foe, 'wrapped');
        expect(hasStatus(user, 'wrapping')).toBe(false);
        use(user, 'Wrap', engine);
        expect(hasStatus(foe, 'wrapped')).toBe(false);
        expect(hasStatus(user, 'wrapping')).toBe(false);
    });
});

describe('Strength: throws the target into another foe', () => {
    it('hurts both, and lands the thrown one beside the other', () => {
        const user = body('player', 'Machop', 1, 'player');
        const thrown = body('enemy-0', 'Pidgey', 2, 'foe');
        const other = body('enemy-1', 'Rattata', 6, 'foe');
        const { engine, keys } = floor(user, [thrown, other]);
        const results = use(user, 'Strength', engine);
        expect(keys()).toContain('dungeon.log.combat.flung');
        expect(results.map(r => r.damage)).toEqual([BALANCE.flingDamage, BALANCE.flingDamage]);
        expect(thrown.stats.hp).toBe(500 - BALANCE.flingDamage);
        expect(other.stats.hp).toBe(500 - BALANCE.flingDamage);
        expect(Math.abs(thrown.position.x - other.position.x)).toBeLessThanOrEqual(1);
    });

    it('throws a lone foe clear across the room, and hurts nobody', () => {
        const user = body('player', 'Machop', 5, 'player');
        const thrown = body('enemy-0', 'Pidgey', 6, 'foe');
        const { engine, keys } = floor(user, [thrown]);
        use(user, 'Strength', engine);
        expect(keys()).toContain('dungeon.log.combat.blown-away');
        expect(thrown.stats.hp).toBe(500);
        expect(thrown.position).not.toEqual({ x: 6, y: 5 });
    });

    it('cannot throw a boss', () => {
        const user = body('player', 'Machop', 1, 'player');
        const boss = body('boss-0', 'Snorlax', 2, 'foe');
        boss.isBoss = true;
        const { engine, keys } = floor(user, [boss, body('enemy-1', 'Rattata', 6, 'foe')]);
        use(user, 'Strength', engine);
        expect(keys()).toContain('dungeon.log.combat.failed');
        expect(boss.position).toEqual({ x: 2, y: 5 });
        expect(boss.stats.hp).toBe(500);
    });
});

describe('Knock Off: the held item flies onto the ground', () => {
    const taken = listen(AppEvents.ITEM_TAKEN);
    const dropped = listen(AppEvents.ITEM_DROPPED);

    it("lands past the target, with no damage dealt", () => {
        const user = body('player', 'Sableye', 1, 'player');
        const foe = body('enemy-0', 'Pidgey', 2, 'foe', { heldItem: 'oran_berry' });
        const { engine, state } = floor(user, [foe]);
        use(user, 'Knock Off', engine);
        expect(foe.stats.hp).toBe(500);
        expect(foe.heldItem).toBeNull();
        expect(lying(state)).toEqual([{ x: 3, y: 5, itemKey: 'oran_berry' }]);
    });

    it("off our own hands: the roster slot empties once and one item lies on the floor", () => {
        const leader = body('player', 'Mew', 2, 'player', { heldItem: 'power_band' });
        const wild = body('enemy-0', 'Sableye', 3, 'foe');
        const { engine, state } = floor(leader, [wild]);
        const atk = leader.stats.atk;
        use(wild, 'Knock Off', engine);
        expect(leader.heldItem).toBeNull();
        expect(leader.stats.atk).toBe(atk - 10);
        expect(taken).toEqual([{ targetId: 'player', itemKey: 'power_band' }]);
        expect(lying(state)).toEqual([{ x: 1, y: 5, itemKey: 'power_band' }]);
        expect(dropped).toHaveLength(1);
        expect(dropped[0]).toMatchObject({ fromBag: true, itemKey: 'power_band' });
        use(wild, 'Knock Off', engine);
        expect(lying(state)).toHaveLength(1);
    });

    it('fails on empty hands, a stuck item and Sticky Hold', () => {
        for (const [ability, heldItem, sticky] of [
            ['Synchronize', null, false],
            ['Synchronize', 'oran_berry', true],
            ['Sticky Hold', 'oran_berry', false],
        ] as const) {
            const user = body('player', 'Sableye', 1, 'player');
            const foe = body('enemy-0', 'Pidgey', 2, 'foe', { ability, heldItem });
            foe.heldItemSticky = sticky;
            const { engine, state, keys } = floor(user, [foe]);
            use(user, 'Knock Off', engine);
            expect(foe.heldItem, ability).toBe(heldItem);
            expect(lying(state)).toEqual([]);
            expect(keys()).toContain('dungeon.log.combat.failed');
        }
    });

    it("on a boss floor, what it knocked loose comes back to the bag as the floor ends", () => {
        const leader = body('player', 'Mew', 2, 'player', { heldItem: 'power_band' });
        const boss = body('boss-0', 'Deoxys', 3, 'foe');
        boss.isBoss = true;
        const { engine, state, bag } = floor(leader, [boss]);
        engine.setAnnihilationVictory(true);
        (engine as unknown as { running: boolean }).running = true;
        use(boss, 'Knock Off', engine);
        expect(lying(state)).toHaveLength(1);
        boss.stats.hp = 0;
        engine.removeEntity(boss);
        expect(bag).toEqual([{ itemKey: 'power_band', count: 1 }]);
        expect(lying(state)).toEqual([]);
    });

    it("a teammate player's own game lets its item go, once, and the host leaves its copy alone", () => {
        const guest = body('player', 'Mew', 2, 'player', { heldItem: 'power_band' });
        const wild = body('enemy-0', 'Sableye', 3, 'foe');
        const { engine, state } = floor(guest, [wild]);
        engine.puppetEnemyPhase = () => true;
        CombatResolver.applyReplicatedHit(wild, guest, 'Knock Off', { damage: 0 }, true, engine);
        expect(guest.heldItem).toBeNull();
        expect(lying(state)).toEqual([{ x: 1, y: 5, itemKey: 'power_band' }]);

        const mirror = { isPlayer: false, isAlly: true, isRemotePeer: true, heldItem: 'power_band', stats: guest.stats };
        expect(knockOffRefusal({ user: wild, holder: mirror, puppet: false, ownLeader: false, anchored: false })).toBe('theirs');
    });

    it('the AI uses it only on a foe that holds something', () => {
        const wild = body('enemy-0', 'Sableye', 3, 'foe');
        wild.moves = ['Knock Off'];
        const leader = body('player', 'Mew', 2, 'player');
        const { engine } = floor(leader, [wild]);
        const picks = () => {
            setGameplayRng(mulberry32(7));
            return new Set(Array.from({ length: 40 }, () => EnemyAI.decide(wild, engine).moveName));
        };
        expect(picks().has('Knock Off')).toBe(false);
        leader.heldItem = 'oran_berry';
        expect(picks().has('Knock Off')).toBe(true);
    });
});

describe.each(['Thief', 'Covet'])('%s: takes the target\'s held item', move => {
    const taken = listen(AppEvents.ITEM_TAKEN);
    const given = listen(AppEvents.ITEM_GIVEN);

    it('hits, and the item moves into the user\'s empty hands', () => {
        const user = body('player', 'Meowth', 1, 'player');
        const foe = body('enemy-0', 'Pidgey', 2, 'foe', { heldItem: 'oran_berry' });
        const { engine, state } = floor(user, [foe]);
        use(user, move, engine);
        expect(foe.stats.hp).toBeLessThan(500);
        expect(user.heldItem).toBe('oran_berry');
        expect(foe.heldItem).toBeNull();
        expect(lying(state)).toEqual([]);
        expect(given).toEqual([{ targetId: 'player', itemKey: 'oran_berry', returnedItemKey: null }]);
    });

    it('takes nothing with full hands, off Shield Dust, or by a miss', () => {
        const run = (user: DungeonEntity, foe: DungeonEntity, roll = 0.5) => {
            const { engine } = floor(user, [foe]);
            setGameplayRng(() => roll);
            use(user, move, engine);
            return foe.heldItem;
        };
        const thief = (heldItem: string | null = null) => body('player', 'Meowth', 1, 'player', { heldItem });
        expect(run(thief('power_band'), body('enemy-0', 'Pidgey', 2, 'foe', { heldItem: 'oran_berry' }))).toBe('oran_berry');
        expect(run(thief(), body('enemy-0', 'Pidgey', 2, 'foe', { heldItem: 'oran_berry', ability: 'Shield Dust' }))).toBe('oran_berry');
        const dodger = body('enemy-0', 'Pidgey', 2, 'foe', { heldItem: 'oran_berry' });
        dodger.stats.statStages.evasion = 20;
        expect(run(thief(), dodger, 0.999)).toBe('oran_berry');
    });

    it('a wild thief\'s loot comes back down where it falls, however it falls', () => {
        const leader = body('player', 'Mew', 2, 'player', { heldItem: 'power_band' });
        const wild = body('enemy-0', 'Meowth', 3, 'foe');
        const { engine, state } = floor(leader, [wild, body('enemy-1', 'Rattata', 9, 'foe')]);
        use(wild, move, engine);
        expect(wild.heldItem).toBe('power_band');
        expect(leader.heldItem).toBeNull();
        expect(taken).toEqual([{ targetId: 'player', itemKey: 'power_band' }]);
        wild.stats.hp = 0;
        engine.removeEntity(wild);
        expect(lying(state)).toEqual([{ x: 3, y: 5, itemKey: 'power_band' }]);
        engine.removeEntity(wild);
        expect(lying(state)).toHaveLength(1);
    });

    it('a teammate player\'s theft on the floor host leaves one drop, addressed to it', () => {
        const wild = body('enemy-0', 'Pidgey', 3, 'foe', { heldItem: 'oran_berry' });
        const host = body('player', 'Mew', 9, 'player');
        const mirror = new RemotePeerEntity('p1', 'Meowth', 20, { x: 2, y: 5 });
        applyCombatSheet(mirror, { species: 'Meowth', level: 20, statuses: [] }, undefined);
        const { engine, state } = floor(host, [wild, mirror]);
        resolvePartyStrike(engine, mirror, { moveName: move, direction: 'right' }, { floorSeed: 1, seq: 2 }, { localPeerId: 'h' });
        expect(wild.heldItem).toBeNull();
        expect(mirror.heldItem ?? null).toBeNull();
        const { drops, fed } = engine.takeHostedItems();
        expect(drops).toMatchObject([{ itemKey: 'oran_berry', count: 1, catcher: 'p1' }]);
        expect(fed).toEqual([]);
        expect(lying(state)).toEqual([{ ...drops[0].at, itemKey: 'oran_berry' }]);
        expect(engine.takeHostedItems().drops).toEqual([]);
    });

    it("a wild leaves a teammate player's item alone on the host: the host cannot empty that hand", () => {
        const wild = body('enemy-0', 'Meowth', 3, 'foe');
        const mirror = new RemotePeerEntity('p1', 'Pidgey', 20, { x: 2, y: 5 });
        mirror.stats.hp = mirror.stats.maxHp = 500;
        mirror.heldItem = 'oran_berry';
        const { engine } = floor(body('player', 'Mew', 9, 'player'), [wild, mirror]);
        use(wild, move, engine);
        expect(mirror.heldItem).toBe('oran_berry');
        expect(wild.heldItem).toBeNull();
    });
});

describe.each(['Bug Bite', 'Pluck'])('%s: eats the food the target carries', move => {
    it('takes a held Berry, and the user gets its effect', () => {
        const user = body('player', 'Weedle', 1, 'player');
        user.stats.hp = 100;
        const foe = body('enemy-0', 'Pidgey', 2, 'foe', { heldItem: 'oran_berry' });
        const { engine, state } = floor(user, [foe]);
        use(user, move, engine);
        expect(foe.heldItem).toBeNull();
        expect(foe.stats.hp).toBeLessThan(500);
        expect(user.stats.hp).toBe(200);
        expect(user.heldItem).toBeNull();
        expect(lying(state)).toEqual([]);
    });

    it('a wild eats one food out of the bag the leader carries, and nothing that is no help', () => {
        const wild = body('enemy-0', 'Weedle', 2, 'foe');
        wild.stats.hp = 100;
        const { engine, bag } = floor(body('player', 'Mew', 1, 'player'), [wild], [
            { itemKey: 'reviver_seed', count: 1 },
            { itemKey: 'blast_seed', count: 1 },
            { itemKey: 'power_band', count: 1 },
            { itemKey: 'oran_berry', count: 2 },
        ]);
        use(wild, move, engine);
        expect(bag.map(p => p.count)).toEqual([1, 1, 1, 1]);
        expect(wild.stats.hp).toBe(200);
    });

    it('leaves what is no food, what is stuck, and what Sticky Hold guards', () => {
        for (const [heldItem, ability, sticky] of [
            ['power_band', 'Synchronize', false],
            ['oran_berry', 'Synchronize', true],
            ['oran_berry', 'Sticky Hold', false],
        ] as const) {
            const user = body('player', 'Weedle', 1, 'player');
            const foe = body('enemy-0', 'Pidgey', 2, 'foe', { heldItem, ability });
            foe.heldItemSticky = sticky;
            use(user, move, floor(user, [foe]).engine);
            expect(foe.heldItem).toBe(heldItem);
        }
    });

    it("a teammate player is fed on its own game, once", () => {
        const wild = body('enemy-0', 'Pidgey', 3, 'foe', { heldItem: 'oran_berry' });
        const mirror = new RemotePeerEntity('p1', 'Weedle', 20, { x: 2, y: 5 });
        applyCombatSheet(mirror, { species: 'Weedle', level: 20, statuses: [] }, undefined);
        const { engine, state } = floor(body('player', 'Mew', 9, 'player'), [wild, mirror]);
        resolvePartyStrike(engine, mirror, { moveName: move, direction: 'right' }, { floorSeed: 1, seq: 2 }, { localPeerId: 'h' });
        expect(wild.heldItem).toBeNull();
        expect(engine.takeHostedItems()).toEqual({ drops: [], fed: ['oran_berry'] });
        expect(lying(state)).toEqual([]);
    });
});

describe('Rapid Spin: frees its user', () => {
    const HOLDS = ['leechSeed', 'immobilized', 'ingrain'] as const;

    it('of Leech Seed, a hold and Ingrain when it hits, and leaves everything else', () => {
        const user = body('player', 'Squirtle', 1, 'player');
        const foe = body('enemy-0', 'Pidgey', 2, 'foe');
        for (const hold of HOLDS) lay(user, hold, 'enemy-0');
        lay(user, 'poison');
        use(user, 'Rapid Spin', floor(user, [foe]).engine);
        expect(foe.stats.hp).toBeLessThan(500);
        expect(user.statuses!.map(s => s.type)).toEqual(['poison']);
    });

    it('when it knocks the target out too, and not when it misses', () => {
        const user = body('player', 'Squirtle', 1, 'player');
        const foe = body('enemy-0', 'Pidgey', 2, 'foe');
        foe.stats.hp = 1;
        lay(user, 'leechSeed', 'enemy-0');
        use(user, 'Rapid Spin', floor(user, [foe]).engine);
        expect(hasStatus(user, 'leechSeed')).toBe(false);

        const whiffer = body('player', 'Squirtle', 1, 'player');
        const dodger = body('enemy-0', 'Pidgey', 2, 'foe');
        dodger.stats.statStages.evasion = 20;
        lay(whiffer, 'leechSeed', 'enemy-0');
        setGameplayRng(() => 0.999);
        use(whiffer, 'Rapid Spin', floor(whiffer, [dodger]).engine);
        expect(hasStatus(whiffer, 'leechSeed')).toBe(true);
    });
});

describe('Feint: straight through Protect', () => {
    it.each(['protect', 'quickGuard', 'matBlock'] as const)('hits through %s and takes it off', guard => {
        const user = body('player', 'Lucario', 1, 'player');
        const foe = body('enemy-0', 'Pidgey', 2, 'foe');
        lay(foe, guard);
        const [result] = use(user, 'Feint', floor(user, [foe]).engine);
        expect(foe.stats.hp).toBeLessThan(500);
        expect(hasStatus(foe, guard)).toBe(false);
        expect(result.cured).toEqual([guard]);
    });

    it('another move is still turned away', () => {
        const user = body('player', 'Lucario', 1, 'player');
        const foe = body('enemy-0', 'Pidgey', 2, 'foe');
        lay(foe, 'protect');
        use(user, 'Quick Attack', floor(user, [foe]).engine);
        expect(foe.stats.hp).toBe(500);
        expect(hasStatus(foe, 'protect')).toBe(true);
    });
});

describe('Shadow Force: straight through Protect', () => {
    it('vanishes first, then strikes through the guard and takes it off', () => {
        const user = body('player', 'Giratina', 1, 'player');
        const foe = body('enemy-0', 'Pidgey', 2, 'foe');
        lay(foe, 'protect');
        const { engine } = floor(user, [foe]);
        use(user, 'Shadow Force', engine);
        expect(foe.stats.hp).toBe(500);
        use(user, 'Shadow Force', engine, { release: true });
        expect(foe.stats.hp).toBeLessThan(500);
        expect(hasStatus(foe, 'protect')).toBe(false);
    });
});

describe('the profiles these read', () => {
    it('three deal no damage of their own, and none is a by-name branch', () => {
        for (const name of ['Wrap', 'Strength', 'Knock Off']) {
            expect(getPMDMove(name), name).toMatchObject({ category: 'Status', basePower: 0, range: 'front-1' });
        }
        expect(getMoveMechanics('Wrap').trap).toEqual({ kind: 'wrap', chance: 1, turns: [2, 4] });
        expect(getMoveMechanics('Knock Off').heldItem).toBe('knock');
        expect(['Thief', 'Covet'].map(m => getMoveMechanics(m).heldItem)).toEqual(['steal', 'steal']);
        expect(['Bug Bite', 'Pluck'].map(m => getMoveMechanics(m).heldItem)).toEqual(['eat', 'eat']);
        expect(['Feint', 'Shadow Force', 'Tackle'].map(m => getMoveMechanics(m).breaksGuard)).toEqual([true, true, false]);
    });

    it('a helpful food is one that does its eater good', () => {
        const helpful = (id: string) => isHelpfulFood(getItemDef(id));
        for (const id of ['oran_berry', 'pecha_berry', 'apple_red', 'heal_seed', 'quick_seed', 'max_elixir']) expect(helpful(id), id).toBe(true);
        for (const id of ['grimy_food', 'sleep_seed', 'blast_seed', 'doom_seed', 'oren_berry', 'reviver_seed', 'joy_seed', 'power_band']) {
            expect(helpful(id), id).toBe(false);
        }
    });
});

describe('a teammate player fells a wild that holds an item', () => {
    it('the host lays it once, for the strike to carry, and nothing is left on the body', () => {
        const wild = body('enemy-0', 'Pidgey', 3, 'foe', { heldItem: 'oran_berry' });
        const { engine, state } = floor(body('player', 'Mew', 9, 'player'), [wild]);
        wild.stats.hp = 0;
        const drop = engine.dropCarriedForPeer('enemy-0');
        expect(drop).toMatchObject({ at: { x: 3, y: 5 }, itemKey: 'oran_berry', count: 1 });
        expect(engine.dropCarriedForPeer('enemy-0')).toBeNull();
        engine.removeEntity(wild);
        expect(lying(state)).toEqual([{ x: 3, y: 5, itemKey: 'oran_berry' }]);
        expect(engine.takeHostedItems().drops).toEqual([]);
    });
});
