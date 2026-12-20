import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { ItemUseHandler } from './item-use-handler';
import { StatusEngine, hasStatus } from './status-engine';
import { PPTracker } from './pp-tracker';
import { getItemDef } from '../../../../shared/config/item-registry';
import { EventBus, AppEvents } from '../../../../shared/events';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { DungeonTurnStore } from './dungeon-turn.store';
import { entityRef, toLogLine, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';

/**
 * Using an item ON a chosen party member (owner, 2026-09-21).
 *
 * Before this, `useItem` passed the acting entity as both user and target,
 * so every Elixir topped up the LEADER and a TM could only ever be taught to
 * the leader. The bag menu now carries a `targetId`; these are the engine's
 * half of that contract:
 *
 *  - the chosen member is the one the effect lands on, and nobody else moves;
 *  - an id for an item that has no per-Pokémon target is IGNORED, not
 *    honoured — a Blast Seed still goes off in front of the user;
 *  - a target that is gone by the time the turn resolves is refused out loud
 *    and the item is kept, never silently redirected to the leader;
 *  - a peer's Pokémon is never a target (doc 10 §2 owner authority).
 */

function makeEntity(overrides: Partial<DungeonEntity> = {}): DungeonEntity {
    return {
        id: 'player',
        speciesName: 'Charmander',
        pokemonId: '0004',
        position: { x: 5, y: 5 },
        direction: 'down',
        stats: {
            hp: 20,
            maxHp: 40,
            atk: 10,
            def: 10,
            spAtk: 10,
            spDef: 10,
            speed: 10,
            level: 12,
            xp: 0,
            types: ['Normal'],
            statStages: {
                atk: 10, def: 10, spAtk: 10, spDef: 10,
                speed: 10, accuracy: 10, evasion: 10,
            },
            travelSpeed: 1,
        },
        moves: ['Scratch'],
        isPlayer: true,
        isAlly: false,
        isBoss: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    } as unknown as DungeonEntity;
}

/** The leader plus one real ally — the smallest party with a choice in it. */
function makeParty() {
    const leader = makeEntity();
    const ally = makeEntity({
        id: 'ally-1',
        speciesName: 'Bulbasaur',
        pokemonId: '0001',
        position: { x: 5, y: 6 },
        isPlayer: false,
        isAlly: true,
        moves: ['Tackle'],
    });
    return { leader, ally };
}

function makeHarness(itemKeys: string[], allies: DungeonEntity[], leader: DungeonEntity) {
    const inventory = itemKeys.map(itemKey => ({ itemKey, count: 1 }));
    const store = {
        inventory: () => inventory,
        removeFromInventory: (key: string) => {
            const entry = inventory.find(i => i.itemKey === key);
            if (entry) entry.count -= 1;
        },
        restoreBelly: () => undefined,
        setEndReason: () => undefined,
        cleanseStickyItems: () => 0,
        terrainData: () => null,
        markExplored: () => undefined,
    } as unknown as DungeonTurnStore;

    // The REAL tracker: PP is what an Elixir is judged on, and a stub that
    // always reports one thirsty slot could not tell the leader's PP from
    // the ally's — which is the whole bug under test.
    const ppTracker = new PPTracker();
    for (const member of [leader, ...allies]) {
        ppTracker.initEntity(member.id, [...member.moves]);
        const slots = ppTracker.getMoveSlotsForEntity(member.id) ?? [];
        for (const slot of slots) ppTracker.deductPP(member.id, slot.name);
    }

    const logged: LogLine[] = [];
    const forgotten: { entity: DungeonEntity; newMove: string }[] = [];
    let forgetAnswer: string | null = null;
    const context = {
        getEntityAt: () => undefined,
        canMoveTo: () => true,
        isWalkable: () => true,
        getTurnNumber: () => 1,
        getPhase: () => 'player',
        addMessage: (key: string | LogLine, params?: LogParams) =>
            void logged.push(toLogLine(key, params)),
        removeEntity: () => undefined,
        getAllEnemies: () => [],
        getAllAllies: () => allies,
        warpEntity: () => false,
        promptMoveReplace: (entity: DungeonEntity, newMove: string) => {
            forgotten.push({ entity, newMove });
            return Promise.resolve(forgetAnswer);
        },
    } as unknown as TurnEngineContext;

    const handler = new ItemUseHandler(store, ppTracker, new StatusEngine(() => 0.9));
    return {
        handler,
        context,
        ppTracker,
        logged,
        forgotten,
        keys: () => logged.map(line => line.key),
        count: (key: string) => inventory.find(i => i.itemKey === key)?.count ?? 0,
        answerForget: (move: string | null) => void (forgetAnswer = move),
    };
}

const pp = (tracker: PPTracker, id: string) =>
    (tracker.getMoveSlotsForEntity(id) ?? []).reduce((sum, slot) => sum + slot.currentPp, 0);

describe('useItem — the chosen party member is the one it lands on', () => {
    it('an Elixir aimed at the ally restores the ALLY’s PP and leaves the leader alone', async () => {
        const { leader, ally } = makeParty();
        const h = makeHarness(['elixir'], [ally], leader);
        const leaderBefore = pp(h.ppTracker, 'player');
        const allyBefore = pp(h.ppTracker, 'ally-1');

        expect(await h.handler.useItem('elixir', leader, h.context, 'ally-1')).toBe(true);

        expect(pp(h.ppTracker, 'ally-1')).toBeGreaterThan(allyBefore);
        expect(pp(h.ppTracker, 'player')).toBe(leaderBefore);
        expect(h.count('elixir')).toBe(0);
    });

    it('a Max Elixir aimed at the ally tops the ally off', async () => {
        const { leader, ally } = makeParty();
        const h = makeHarness(['max_elixir'], [ally], leader);
        const allyMax = (h.ppTracker.getMoveSlotsForEntity('ally-1') ?? [])
            .reduce((sum, slot) => sum + slot.maxPp, 0);

        expect(await h.handler.useItem('max_elixir', leader, h.context, 'ally-1')).toBe(true);
        expect(pp(h.ppTracker, 'ally-1')).toBe(allyMax);
    });

    it('no targetId is the leader — the flow every item had before the picker', async () => {
        const { leader, ally } = makeParty();
        const h = makeHarness(['elixir'], [ally], leader);
        const leaderBefore = pp(h.ppTracker, 'player');
        const allyBefore = pp(h.ppTracker, 'ally-1');

        expect(await h.handler.useItem('elixir', leader, h.context)).toBe(true);
        expect(pp(h.ppTracker, 'player')).toBeGreaterThan(leaderBefore);
        expect(pp(h.ppTracker, 'ally-1')).toBe(allyBefore);
    });

    it('an Oran Berry aimed at the ally heals the ally only', async () => {
        const { leader, ally } = makeParty();
        ally.stats.hp = 5;
        const h = makeHarness(['oran_berry'], [ally], leader);

        expect(await h.handler.useItem('oran_berry', leader, h.context, 'ally-1')).toBe(true);
        expect(ally.stats.hp).toBe(ally.stats.maxHp);
        expect(leader.stats.hp).toBe(20);
    });

    it('a vitamin aimed at the ally raises the ALLY and announces the ally for persistence', async () => {
        const { leader, ally } = makeParty();
        const h = makeHarness(['protein'], [ally], leader);
        const emit = vi.spyOn(EventBus, 'emit');

        expect(await h.handler.useItem('protein', leader, h.context, 'ally-1')).toBe(true);
        expect(ally.stats.atk).toBe(11);
        expect(leader.stats.atk).toBe(10);
        expect(emit).toHaveBeenCalledWith(
            AppEvents.ITEM_STAT_BOOST,
            expect.objectContaining({ entityId: 'ally-1', stat: 'atk' }),
        );
        emit.mockRestore();
    });

    it('a Gummi aimed at the ally credits the ally’s roster entry', async () => {
        const { leader, ally } = makeParty();
        const h = makeHarness(['wonder_gummi'], [ally], leader);
        const emit = vi.spyOn(EventBus, 'emit');

        expect(await h.handler.useItem('wonder_gummi', leader, h.context, 'ally-1')).toBe(true);
        expect(emit).toHaveBeenCalledWith(
            AppEvents.ITEM_IQ_GAIN,
            expect.objectContaining({ entityId: 'ally-1', itemKey: 'wonder_gummi' }),
        );
        emit.mockRestore();
    });

    // A lookalike asks "who?" as its counterpart does (doc 06 §3.12, #6643),
    // and what lands on the pick is still its OWN effect.
    it('a Dropeye Seed aimed at the ally gives the ALLY Dropeye, and cures nothing', async () => {
        const { leader, ally } = makeParty();
        ally.statuses = [
            { type: 'blinker', turnsLeft: 5 },
            { type: 'confusion', turnsLeft: 5 },
        ];
        const h = makeHarness(['dropeye_seed'], [ally], leader);

        expect(await h.handler.useItem('dropeye_seed', leader, h.context, 'ally-1')).toBe(true);
        expect(hasStatus(ally, 'dropeye')).toBe(true);
        // Not the Eyedrop Seed: the confusion stays. Blinker goes only
        // because Dropeye takes its slot (doc 06 §3.12, "One slot each").
        expect(hasStatus(ally, 'confusion')).toBe(true);
        expect(hasStatus(ally, 'blinker')).toBe(false);
        expect(hasStatus(leader, 'dropeye')).toBe(false);
        expect(h.count('dropeye_seed')).toBe(0);
    });

    it('a Wander Gummi aimed at the ally blinds the ALLY and raises no IQ', async () => {
        const { leader, ally } = makeParty();
        const h = makeHarness(['wander_gummi'], [ally], leader);
        const emit = vi.spyOn(EventBus, 'emit');

        expect(await h.handler.useItem('wander_gummi', leader, h.context, 'ally-1')).toBe(true);
        expect(hasStatus(ally, 'blinker')).toBe(true);
        expect(hasStatus(leader, 'blinker')).toBe(false);
        expect(emit).not.toHaveBeenCalledWith(AppEvents.ITEM_IQ_GAIN, expect.anything());
        emit.mockRestore();
    });

    it('a Quick Seed aimed at the ally speeds up the ally only', async () => {
        const { leader, ally } = makeParty();
        const h = makeHarness(['quick_seed'], [ally], leader);

        expect(await h.handler.useItem('quick_seed', leader, h.context, 'ally-1')).toBe(true);
        expect(ally.stats.travelSpeed).toBeGreaterThan(1);
        expect(leader.stats.travelSpeed).toBe(1);
    });
});

describe('useItem — targets that must not be honoured', () => {
    it('ignores a targetId on an item with no per-Pokémon target', async () => {
        const { leader, ally } = makeParty();
        const h = makeHarness(['escape_orb'], [ally], leader);

        expect(await h.handler.useItem('escape_orb', leader, h.context, 'ally-1')).toBe(true);
        // The escape is the USER's, whatever the action carried.
        expect(h.logged).toContainEqual({
            key: 'dungeon.log.item.escape',
            params: { name: entityRef('self', 'Charmander'), item: 'Escape Orb' },
        });
    });

    it('refuses a target that is gone and KEEPS the item', async () => {
        const { leader, ally } = makeParty();
        const h = makeHarness(['max_elixir'], [ally], leader);

        expect(await h.handler.useItem('max_elixir', leader, h.context, 'ally-99')).toBe(false);
        expect(h.keys()).toContain('dungeon.log.item.target-gone');
        expect(h.count('max_elixir')).toBe(1);
    });

    it('refuses a fainted ally rather than feeding the leader instead', async () => {
        const { leader, ally } = makeParty();
        ally.stats.hp = 0;
        const h = makeHarness(['max_elixir'], [ally], leader);
        const leaderBefore = pp(h.ppTracker, 'player');

        expect(await h.handler.useItem('max_elixir', leader, h.context, 'ally-1')).toBe(false);
        expect(h.keys()).toContain('dungeon.log.item.target-gone');
        expect(pp(h.ppTracker, 'player')).toBe(leaderBefore);
        expect(h.count('max_elixir')).toBe(1);
    });

    it('refuses a peer’s Pokémon — owner authority, doc 10 §2', async () => {
        const { leader, ally } = makeParty();
        (ally as { isRemotePeer?: boolean }).isRemotePeer = true;
        const h = makeHarness(['max_elixir'], [ally], leader);

        expect(await h.handler.useItem('max_elixir', leader, h.context, 'ally-1')).toBe(false);
        expect(h.keys()).toContain('dungeon.log.item.target-gone');
        expect(h.count('max_elixir')).toBe(1);
    });
});

/**
 * Muzzled (doc 30 §1.1, G4d) meets the target picker.
 *
 * The two features landed on the same six lines of `useItem` and compose on
 * one question: whose mouth is the muzzle on? "Cannot eat" is a fact about
 * the EATER, so the gate moved onto the resolved target — a muzzled leader
 * can still feed the partner, a muzzled partner refuses what is held out to
 * them, and with no target picked the two are the same Pokémon, which is the
 * gate exactly as it shipped.
 */
describe('useItem — a muzzle belongs to the eater, not the bag', () => {
    const muzzle = (entity: DungeonEntity) => {
        entity.statuses = [{ type: 'muzzled', turnsLeft: 5 } as never];
    };

    it('still refuses a muzzled leader eating for themself (the shipped gate)', async () => {
        const { leader, ally } = makeParty();
        muzzle(leader);
        leader.stats.hp = 5;
        const h = makeHarness(['oran_berry'], [ally], leader);

        expect(await h.handler.useItem('oran_berry', leader, h.context)).toBe(false);
        expect(h.keys()).toContain('dungeon.log.status.muzzled.blocked');
        expect(leader.stats.hp).toBe(5);
        expect(h.count('oran_berry')).toBe(1);
    });

    it('lets a muzzled leader feed the berry to an unmuzzled partner', async () => {
        const { leader, ally } = makeParty();
        muzzle(leader);
        ally.stats.hp = 5;
        const h = makeHarness(['oran_berry'], [ally], leader);

        expect(await h.handler.useItem('oran_berry', leader, h.context, 'ally-1')).toBe(true);
        expect(ally.stats.hp).toBe(ally.stats.maxHp);
        expect(h.keys()).not.toContain('dungeon.log.status.muzzled.blocked');
        expect(h.count('oran_berry')).toBe(0);
    });

    it('refuses a muzzled PARTNER by name, and keeps the berry', async () => {
        const { leader, ally } = makeParty();
        muzzle(ally);
        ally.stats.hp = 5;
        const h = makeHarness(['oran_berry'], [ally], leader);

        expect(await h.handler.useItem('oran_berry', leader, h.context, 'ally-1')).toBe(false);
        expect(h.logged).toContainEqual({
            key: 'dungeon.log.status.muzzled.blocked',
            params: { name: entityRef('ally', 'Bulbasaur'), item: 'Oran Berry' },
        });
        expect(ally.stats.hp).toBe(5);
        expect(h.count('oran_berry')).toBe(1);
    });

    it('a TM is not eaten — a muzzled partner still learns from the disc', async () => {
        const { leader, ally } = makeParty();
        muzzle(ally);
        const h = makeHarness(['tm_energy_ball'], [ally], leader);

        expect(await h.handler.useItem('tm_energy_ball', leader, h.context, 'ally-1')).toBe(true);
        expect(ally.moves).toContain('Energy Ball');
        expect(h.keys()).not.toContain('dungeon.log.status.muzzled.blocked');
    });
});

describe('TMs — the chosen Pokémon learns it, and picks what to forget', () => {
    // Energy Ball: the dex gives it to Bulbasaur (the ally) and to neither
    // Charmander (the leader) nor Geodude, so one disc exercises "learns it",
    // "was not the leader" and "can't learn it" without a second fixture.
    const TM = 'tm_energy_ball';
    const MOVE = 'Energy Ball';

    it('teaches the chosen ALLY, not the leader, and spends the disc', async () => {
        const { leader, ally } = makeParty();
        const h = makeHarness([TM], [ally], leader);

        const taught = await h.handler.useItem(TM, leader, h.context, 'ally-1');
        expect(taught).toBe(true);
        expect(ally.moves).toContain(MOVE);
        expect(leader.moves).not.toContain(MOVE);
        expect(h.count(TM)).toBe(0);
        // The new slot is tracked, so it has PP the moment the floor resumes
        expect(h.ppTracker.getMoveSlotsForEntity('ally-1')?.map(s => s.name))
            .toContain(MOVE);
    });

    it('a full moveset asks the chosen Pokémon what to forget, and swaps in place', async () => {
        const { leader, ally } = makeParty();
        ally.moves = ['Tackle', 'Growl', 'Vine Whip', 'Razor Leaf'];
        const h = makeHarness([TM], [ally], leader);
        h.answerForget('Growl');

        expect(await h.handler.useItem(TM, leader, h.context, 'ally-1')).toBe(true);
        // Asked about the ALLY — the keep-4 dialog names whoever is learning
        expect(h.forgotten).toEqual([{ entity: ally, newMove: MOVE }]);
        expect(ally.moves).toEqual(['Tackle', MOVE, 'Vine Whip', 'Razor Leaf']);
        expect(h.count(TM)).toBe(0);
    });

    it('backing out of the forget page keeps both the moveset and the TM', async () => {
        const { leader, ally } = makeParty();
        ally.moves = ['Tackle', 'Growl', 'Vine Whip', 'Razor Leaf'];
        const h = makeHarness([TM], [ally], leader);
        h.answerForget(null);

        expect(await h.handler.useItem(TM, leader, h.context, 'ally-1')).toBe(false);
        expect(ally.moves).toEqual(['Tackle', 'Growl', 'Vine Whip', 'Razor Leaf']);
        expect(h.count(TM)).toBe(1);
        expect(h.keys()).toContain('dungeon.log.move.kept');
    });

    it('an incompatible species is refused by name and the disc survives', async () => {
        const { leader, ally } = makeParty();
        const incompatible = makeEntity({
            id: 'ally-2',
            speciesName: 'Geodude',
            pokemonId: '0074',
            isPlayer: false,
            isAlly: true,
            moves: ['Tackle'],
        });
        const h = makeHarness([TM], [ally, incompatible], leader);

        expect(await h.handler.useItem(TM, leader, h.context, 'ally-2')).toBe(false);
        expect(incompatible.moves).toEqual(['Tackle']);
        expect(h.count(TM)).toBe(1);
        expect(h.keys()).toContain('dungeon.log.item.cannot-learn');
    });

    it('a Pokémon that already knows the move keeps the disc', async () => {
        const { leader, ally } = makeParty();
        ally.moves = [MOVE];
        const h = makeHarness([TM], [ally], leader);

        expect(await h.handler.useItem(TM, leader, h.context, 'ally-1')).toBe(false);
        expect(h.count(TM)).toBe(1);
        expect(h.keys()).toContain('dungeon.log.item.already-knows');
    });

    it('the TMs under test exist in the registry with the moves this spec names', () => {
        expect(getItemDef(TM)?.effect).toEqual({ kind: 'teach-move', move: MOVE });
    });
});
