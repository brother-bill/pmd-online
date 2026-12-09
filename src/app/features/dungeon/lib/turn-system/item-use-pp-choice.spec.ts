import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle can't boot under
// jsdom, so the package is stubbed — from the ONE shared factory, which has
// real emitter semantics (see `src/testing/phaser.mock.ts`).
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { ItemUseHandler } from './item-use-handler';
import { StatusEngine } from './status-engine';
import { PPTracker } from './pp-tracker';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { DungeonTurnStore } from './dungeon-turn.store';
import { entityRef, toLogLine, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';

/**
 * "Restore which move?" — the engine half (owner, 2026-09-22).
 *
 * An Elixir restores 10 PP to ONE move, and this handler used to choose that
 * move itself: the first slot with room in it, whatever the player was saving
 * the drink for. The pick is the bag menu's now and arrives ON the action, so
 * item use stays one committed action for turn order — there is no prompt
 * here and there must never be one.
 *
 * What that leaves the executor to get right, and what these assert:
 *
 *  - a chosen move is the one that fills, even when an emptier slot sits
 *    above it (the bug: "first depleted" is not "the one I meant");
 *  - NO choice still auto-picks — an AI ally's use, a thrown Leppa Berry and
 *    a peer's supportive throw all come through with nobody having chosen;
 *  - a choice that no longer applies (the slot filled, the move was swapped
 *    out by a TM) is refused out loud and KEEPS the item, never quietly
 *    redirected to another slot — the same call `resolveUseTarget` makes
 *    about a party member who left between the pick and the turn;
 *  - a Max Elixir ignores one: it reaches every slot by definition.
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
        moves: ['Scratch', 'Ember'],
        isPlayer: true,
        isAlly: false,
        isBoss: false,
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    } as unknown as DungeonEntity;
}

function makeHarness(itemKeys: string[], leader: DungeonEntity, allies: DungeonEntity[] = []) {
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

    // The REAL tracker: which SLOT moved is the whole question here, and a
    // stub that reports one thirsty slot could not tell two apart.
    const ppTracker = new PPTracker();
    for (const member of [leader, ...allies]) {
        ppTracker.initEntity(member.id, [...member.moves]);
    }

    const logged: LogLine[] = [];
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
    } as unknown as TurnEngineContext;

    const handler = new ItemUseHandler(store, ppTracker, new StatusEngine(() => 0.9));
    return {
        handler,
        context,
        ppTracker,
        logged,
        keys: () => logged.map(line => line.key),
        count: (key: string) => inventory.find(i => i.itemKey === key)?.count ?? 0,
        /** Spend `casts` PP of one move, so a slot has room in it. */
        spend: (entityId: string, move: string, casts: number) => {
            for (let i = 0; i < casts; i++) ppTracker.deductPP(entityId, move);
        },
        pp: (entityId: string, move: string) =>
            (ppTracker.getMoveSlotsForEntity(entityId) ?? []).find(s => s.name === move)?.currentPp
            ?? -1,
    };
}

describe('Elixir — the chosen move is the one that fills', () => {
    it('restores the move the player picked, not the first depleted slot', async () => {
        const leader = makeEntity();
        const h = makeHarness(['elixir'], leader);
        h.spend('player', 'Scratch', 4);
        h.spend('player', 'Ember', 3);
        const scratchBefore = h.pp('player', 'Scratch');
        const emberBefore = h.pp('player', 'Ember');
        const emberMax = (h.ppTracker.getMoveSlotsForEntity('player') ?? [])
            .find(s => s.name === 'Ember')!.maxPp;

        expect(await h.handler.useItem('elixir', leader, h.context, undefined, 'Ember')).toBe(true);

        expect(h.pp('player', 'Ember')).toBe(Math.min(emberMax, emberBefore + 10));
        expect(h.pp('player', 'Ember')).toBeGreaterThan(emberBefore);
        // Scratch is FIRST and depleted — the old auto-pick took exactly this
        // slot, which is the bug.
        expect(h.pp('player', 'Scratch')).toBe(scratchBefore);
        expect(h.count('elixir')).toBe(0);
        expect(h.logged).toContainEqual({
            key: 'dungeon.log.item.pp-one',
            params: { name: entityRef('self', 'Charmander'), item: 'Elixir', move: 'Ember' },
        });
    });

    it('caps the chosen slot at its max, as the tracker always has', async () => {
        const leader = makeEntity();
        const h = makeHarness(['elixir'], leader);
        h.spend('player', 'Ember', 1);
        const max = (h.ppTracker.getMoveSlotsForEntity('player') ?? [])
            .find(s => s.name === 'Ember')!.maxPp;

        expect(await h.handler.useItem('elixir', leader, h.context, undefined, 'Ember')).toBe(true);
        expect(h.pp('player', 'Ember')).toBe(max);
    });

    it('lands on the chosen ALLY’s chosen move — both halves of the pick', async () => {
        const leader = makeEntity();
        const ally = makeEntity({
            id: 'ally-1',
            speciesName: 'Bulbasaur',
            isPlayer: false,
            isAlly: true,
            moves: ['Tackle', 'Vine Whip'],
        });
        const h = makeHarness(['elixir'], leader, [ally]);
        h.spend('player', 'Scratch', 5);
        h.spend('ally-1', 'Tackle', 5);
        h.spend('ally-1', 'Vine Whip', 5);
        const leaderBefore = h.pp('player', 'Scratch');
        const tackleBefore = h.pp('ally-1', 'Tackle');
        const vineBefore = h.pp('ally-1', 'Vine Whip');
        const vineMax = (h.ppTracker.getMoveSlotsForEntity('ally-1') ?? [])
            .find(s => s.name === 'Vine Whip')!.maxPp;

        expect(
            await h.handler.useItem('elixir', leader, h.context, 'ally-1', 'Vine Whip'),
        ).toBe(true);

        expect(h.pp('ally-1', 'Vine Whip')).toBe(Math.min(vineMax, vineBefore + 10));
        // Tackle is the ally's FIRST depleted slot — untouched.
        expect(h.pp('ally-1', 'Tackle')).toBe(tackleBefore);
        expect(h.pp('player', 'Scratch')).toBe(leaderBefore);
    });
});

describe('Elixir — nobody chose, so the executor still picks', () => {
    it('falls back to the first depleted slot (an AI ally’s use, a thrown berry)', async () => {
        const leader = makeEntity();
        const h = makeHarness(['elixir'], leader);
        h.spend('player', 'Scratch', 4);
        h.spend('player', 'Ember', 3);
        const emberBefore = h.pp('player', 'Ember');
        const scratchBefore = h.pp('player', 'Scratch');
        const scratchMax = (h.ppTracker.getMoveSlotsForEntity('player') ?? [])
            .find(s => s.name === 'Scratch')!.maxPp;

        expect(await h.handler.useItem('elixir', leader, h.context)).toBe(true);
        expect(h.pp('player', 'Scratch')).toBe(Math.min(scratchMax, scratchBefore + 10));
        expect(h.pp('player', 'Ember')).toBe(emberBefore);
    });

    it('says every move is full when there is nothing to top up, and keeps it', async () => {
        const leader = makeEntity();
        const h = makeHarness(['elixir'], leader);

        expect(await h.handler.useItem('elixir', leader, h.context)).toBe(false);
        expect(h.keys()).toContain('dungeon.log.item.pp-full');
        expect(h.count('elixir')).toBe(1);
    });
});

describe('Elixir — a pick that no longer applies is refused, never redirected', () => {
    it('refuses a move that filled up in the meantime and KEEPS the item', async () => {
        const leader = makeEntity();
        const h = makeHarness(['elixir'], leader);
        // Scratch has room; Ember — the one picked — does not.
        h.spend('player', 'Scratch', 5);
        const scratchBefore = h.pp('player', 'Scratch');

        expect(await h.handler.useItem('elixir', leader, h.context, undefined, 'Ember')).toBe(
            false,
        );
        expect(h.logged).toContainEqual({
            key: 'dungeon.log.item.pp-move-full',
            params: { move: 'Ember' },
        });
        // NOT silently spent on Scratch, which is what the auto-pick would do.
        expect(h.pp('player', 'Scratch')).toBe(scratchBefore);
        expect(h.count('elixir')).toBe(1);
    });

    it('refuses a move the Pokémon does not have a slot for', async () => {
        const leader = makeEntity();
        const h = makeHarness(['elixir'], leader);
        h.spend('player', 'Scratch', 5);

        expect(
            await h.handler.useItem('elixir', leader, h.context, undefined, 'Solar Beam'),
        ).toBe(false);
        expect(h.logged).toContainEqual({
            key: 'dungeon.log.item.pp-move-gone',
            params: { name: entityRef('self', 'Charmander'), move: 'Solar Beam' },
        });
        expect(h.count('elixir')).toBe(1);
    });
});

describe('Max Elixir — nothing to choose', () => {
    it('tops every slot off and ignores a move that rode along', async () => {
        const leader = makeEntity();
        const h = makeHarness(['max_elixir'], leader);
        h.spend('player', 'Scratch', 5);
        h.spend('player', 'Ember', 5);
        const slots = h.ppTracker.getMoveSlotsForEntity('player') ?? [];

        expect(
            await h.handler.useItem('max_elixir', leader, h.context, undefined, 'Ember'),
        ).toBe(true);
        for (const slot of slots) {
            expect(h.pp('player', slot.name)).toBe(slot.maxPp);
        }
        expect(h.keys()).toContain('dungeon.log.item.pp-all');
    });
});

describe('Leppa Berry — aimed at the partner, it is the partner’s PP (#6037)', () => {
    function party() {
        const leader = makeEntity();
        const ally = makeEntity({
            id: 'ally-1',
            speciesName: 'Bulbasaur',
            position: { x: 5, y: 6 },
            isPlayer: false,
            isAlly: true,
            moves: ['Tackle', 'Vine Whip'],
        });
        const h = makeHarness(['leppa_berry'], leader, [ally]);
        // Both sides thirsty, so a berry landing on the wrong one would show.
        h.spend('player', 'Scratch', 12);
        h.spend('ally-1', 'Tackle', 12);
        return { leader, ally, h };
    }

    it('fed from the bag to the ally: the ally’s move fills, the leader’s does not', async () => {
        const { leader, h } = party();
        const leaderBefore = h.pp('player', 'Scratch');
        const tackleBefore = h.pp('ally-1', 'Tackle');

        expect(await h.handler.useItem('leppa_berry', leader, h.context, 'ally-1')).toBe(true);

        expect(h.pp('ally-1', 'Tackle')).toBe(tackleBefore + 10);
        expect(h.pp('player', 'Scratch')).toBe(leaderBefore);
        expect(h.count('leppa_berry')).toBe(0);
    });

    it('thrown at the ally: it lands on the ally and restores the ally’s PP', async () => {
        const { leader, ally, h } = party();
        const leaderBefore = h.pp('player', 'Scratch');
        const tackleBefore = h.pp('ally-1', 'Tackle');
        // The leader faces down; the ally stands on the next tile.
        const context = {
            ...h.context,
            getEntityAt: (pos: { x: number; y: number }) =>
                pos.x === ally.position.x && pos.y === ally.position.y ? ally : undefined,
        } as TurnEngineContext;

        expect(await h.handler.throwItem('leppa_berry', leader, context)).toBe(true);

        expect(h.pp('ally-1', 'Tackle')).toBe(tackleBefore + 10);
        expect(h.pp('player', 'Scratch')).toBe(leaderBefore);
        expect(h.count('leppa_berry')).toBe(0);
    });
});
