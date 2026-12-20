import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle cannot boot under
// jsdom: the ONE shared factory, never a hand-rolled stub.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { TestBed } from '@angular/core/testing';
import { afterEach, describe, expect, it } from 'vitest';
import { ItemUseHandler } from './item-use-handler';
import { PPTracker } from './pp-tracker';
import { StatusEngine, hasStatus } from './status-engine';
import { createEntityStats } from './entity-stats-factory';
import { DungeonTurnStore } from './dungeon-turn.store';
import { EntityGrid } from './entity-grid';
import { TurnEngine } from './turn-engine';
import { who } from './log-ref';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { GridPosition } from '../../../../shared/types/grid';
import { BALANCE } from '../../../../shared/config/balance.config';
import { getItemDef } from '../../../../shared/config/item-registry';
import { LOOKALIKE_LOG } from '../../../../shared/config/lookalike-log.config';
import { AppEvents, EventBus } from '../../../../shared/events';
import { toLogLine, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';
import { speciesIqGain } from '../../../../shared/lib/pokemon-data/pmd-gummi';

/**
 * The bag-use lookalikes (doc 06 §3.12, #6643), as Explorers of Sky has
 * them (the Mystery Dungeon Wiki's item pages): each one for its own species
 * and for another, eaten, and thrown where Sky throws it. Through the real
 * `ItemUseHandler`, status engine and PP tracker; the belly is a stub with
 * the real cap and the apples' max-belly rule.
 */

const N = BALANCE.eatenItemBelly;
const SIDE = 'dungeon.log.item.belly-side';

function body(id: string, species = 'Pikachu', overrides: Partial<DungeonEntity> = {}): DungeonEntity {
    return {
        id,
        speciesName: species,
        pokemonId: '0025',
        position: { x: 5, y: 5 },
        direction: 'right',
        stats: createEntityStats('Pikachu', 10),
        moves: ['Tackle', 'Thunder Shock'],
        isPlayer: id === 'player',
        isAlly: id.startsWith('ally'),
        isBoss: false,
        statuses: [],
        waitForAction: () => Promise.resolve({ type: 'wait' as const }),
        executeAction: () => Promise.resolve(),
        destroy: () => undefined,
        ...overrides,
    } as DungeonEntity;
}

interface HarnessOptions {
    belly?: number;
    maxBelly?: number;
    allies?: DungeonEntity[];
    entityAt?: (p: GridPosition) => DungeonEntity | undefined;
    warps?: boolean;
    puppet?: boolean;
}

function harness(items: string[], options: HarnessOptions = {}) {
    const inventory = items.map(itemKey => ({ itemKey, count: 5 }));
    const belly = { now: options.belly ?? 50, max: options.maxBelly ?? 100 };
    const store = {
        inventory: () => inventory,
        downedTeammates: () => [],
        removeFromInventory: (key: string) => {
            const entry = inventory.find(i => i.itemKey === key);
            if (entry) entry.count -= 1;
        },
        restoreBelly: vi.fn((amount: number) => {
            const before = belly.now;
            belly.now = Math.min(belly.max, belly.now + amount);
            return belly.now - before;
        }),
        raiseMaxBelly: vi.fn((amount: number) => {
            const granted = Math.max(0, Math.min(amount, BALANCE.maxBellyCeiling - belly.max));
            belly.max += granted;
            belly.now = belly.max;
            return granted;
        }),
        terrainData: () => null,
        markExplored: () => undefined,
    } as unknown as DungeonTurnStore;
    const pp = new PPTracker();
    const handler = new ItemUseHandler(store, pp, new StatusEngine(() => 0.5), {
        getTileStateAt: () => undefined,
        setItemAt: () => undefined,
    });
    const logged: LogLine[] = [];
    const warped: string[] = [];
    const defeated: { target: string; killer?: string }[] = [];
    const context = {
        addMessage: (key: string | LogLine, params?: LogParams) => void logged.push(toLogLine(key, params)),
        getEntityAt: options.entityAt ?? (() => undefined),
        isWalkable: (p: GridPosition) => p.x >= 0 && p.x < 12,
        getAllAllies: () => options.allies ?? [],
        getAllEnemies: () => [],
        isMpPuppet: () => options.puppet ?? false,
        warpEntity: (entity: DungeonEntity) => {
            warped.push(entity.id);
            return options.warps ?? true;
        },
        defeatEntity: async (target: DungeonEntity, killer?: DungeonEntity) =>
            void defeated.push({ target: target.id, killer: killer?.id }),
    } as unknown as TurnEngineContext;
    return {
        handler,
        context,
        logged,
        keys: () => logged.map(line => line.key),
        belly,
        pp,
        warped,
        defeated,
        count: (key: string) => inventory.find(i => i.itemKey === key)?.count ?? 0,
    };
}

/** A foe standing right of the thrower (at 5,5 facing right). */
function foeAhead(overrides: Partial<DungeonEntity> = {}) {
    const foe = body('enemy-1', 'Rattata', { position: { x: 7, y: 5 }, ...overrides });
    const entityAt = (p: GridPosition) => (p.x === foe.position.x && p.y === foe.position.y ? foe : undefined);
    return { foe, entityAt };
}

function iqEvents(): { entityId: string; itemKey: string }[] {
    const seen: { entityId: string; itemKey: string }[] = [];
    EventBus.on(AppEvents.ITEM_IQ_GAIN, data => void seen.push(data));
    return seen;
}

describe('Oren Berry: it hurts', () => {
    it.each(['Pikachu', 'Linoone'])('eaten by a %s: the eater takes 10, and the belly gets its +5', async species => {
        const eater = body('player', species);
        eater.stats.hp = 30;
        const damaged: number[] = [];
        EventBus.on(AppEvents.ENTITY_DAMAGED, data => void damaged.push(data.damage));
        const h = harness(['oren_berry']);
        expect(await h.handler.useItem('oren_berry', eater, h.context)).toBe(true);
        expect(eater.stats.hp).toBe(20);
        expect(h.count('oren_berry')).toBe(4);
        expect(h.logged[0]).toEqual(toLogLine(LOOKALIKE_LOG.hurt, { name: who(eater), item: 'Oren Berry', amount: 10 }));
        expect(h.keys()).toEqual([LOOKALIKE_LOG.hurt, SIDE]);
        expect(h.belly.now).toBe(50 + N);
        expect(damaged).toEqual([10]);
    });

    it('fed to a partner, the partner takes it (it is the eater), and the team belly fills', async () => {
        const leader = body('player');
        const partner = body('ally-1', 'Bulbasaur');
        partner.stats.hp = 25;
        const h = harness(['oren_berry'], { allies: [partner] });
        expect(await h.handler.useItem('oren_berry', leader, h.context, partner.id)).toBe(true);
        expect(partner.stats.hp).toBe(15);
        expect(leader.stats.hp).toBe(leader.stats.maxHp);
        expect(h.belly.now).toBe(50 + N);
    });

    it('can knock its eater out, which the turn settles: no pipeline here and no pouch to heal it back', async () => {
        const eater = body('player', 'Dedenne');
        eater.stats.ability = 'Cheek Pouch';
        delete eater.stats.secondAbility;
        eater.stats.hp = 10;
        const h = harness(['oren_berry']);
        expect(await h.handler.useItem('oren_berry', eater, h.context)).toBe(true);
        expect(eater.stats.hp).toBe(0);
        expect(h.defeated).toEqual([]);
        expect(eater.cudChew).toBeUndefined();
    });

    it('thrown, whoever it hits takes the 10; a knock-out is the thrower\'s, and nobody\'s belly fills', async () => {
        const { foe, entityAt } = foeAhead();
        foe.stats.hp = 25;
        const h = harness(['oren_berry'], { entityAt });
        expect(await h.handler.throwItem('oren_berry', body('player'), h.context)).toBe(true);
        expect(foe.stats.hp).toBe(15);
        expect(h.keys()).toContain(LOOKALIKE_LOG.hurt);
        expect(h.belly.now).toBe(50);
        expect(h.defeated).toEqual([]);

        foe.stats.hp = 4;
        await h.handler.throwItem('oren_berry', body('player'), h.context);
        expect(foe.stats.hp).toBe(0);
        expect(h.defeated).toEqual([{ target: 'enemy-1', killer: 'player' }]);
    });

    it('thrown on a party floor, the host counts the hurt as the hit\'s damage, faint and all', () => {
        const { foe, entityAt } = foeAhead();
        foe.stats.hp = 25;
        const h = harness([], { entityAt });
        const hit = h.handler.resolveHostThrow('oren_berry', body('player'), h.context);
        expect(hit.hits).toHaveLength(1);
        expect(hit.hits[0]).toMatchObject({ targetEnemyId: 'enemy-1', damage: 10, hpAfter: 15 });
        expect(hit.defeats).toEqual([]);

        foe.stats.hp = 6;
        const kill = h.handler.resolveHostThrow('oren_berry', body('player'), h.context);
        expect(kill.hits[0]).toMatchObject({ damage: 10, hpAfter: 0, fainted: true });
        expect(kill.defeats).toEqual(['enemy-1']);
        expect(foe.stats.hp).toBe(0);
    });

    it('is never a help a teammate\'s client is handed: thrown at a peer, it bounces', async () => {
        const peer = body('peer-1', 'Pikachu', { position: { x: 7, y: 5 }, isRemotePeer: true, isAlly: true });
        peer.stats.hp = 20;
        const h = harness(['oren_berry'], { entityAt: p => (p.x === 7 && p.y === 5 ? peer : undefined) });
        await h.handler.throwItem('oren_berry', body('player'), h.context);
        expect(peer.stats.hp).toBe(20);
        expect(h.keys()).toContain('dungeon.log.item.throw-bounced');
    });
});

describe('Via Seed: "See-ya!"', () => {
    it.each(['Pikachu', 'Abra'])('eaten by a %s: the line, then the warp, and +5 belly', async species => {
        const eater = body('player', species);
        const h = harness(['via_seed']);
        expect(await h.handler.useItem('via_seed', eater, h.context)).toBe(true);
        expect(h.warped).toEqual(['player']);
        expect(h.keys()).toEqual([LOOKALIKE_LOG.seeYa, 'dungeon.log.item.warped', SIDE]);
        expect(h.logged[0]!.params).toEqual({ name: who(eater) });
        expect(h.belly.now).toBe(50 + N);
    });

    it('with nowhere to land, it says so, and is still eaten', async () => {
        const h = harness(['via_seed'], { warps: false });
        expect(await h.handler.useItem('via_seed', body('player'), h.context)).toBe(true);
        expect(h.keys()).toEqual([LOOKALIKE_LOG.seeYa, 'story.dungeon.item.no-effect', SIDE]);
        expect(h.count('via_seed')).toBe(4);
    });

    it('thrown, the foe it hits says it and warps; no belly', async () => {
        const { entityAt } = foeAhead();
        const h = harness(['via_seed'], { entityAt });
        await h.handler.throwItem('via_seed', body('player'), h.context);
        expect(h.warped).toEqual(['enemy-1']);
        expect(h.keys()).toContain(LOOKALIKE_LOG.seeYa);
        expect(h.belly.now).toBe(50);
    });

    it('thrown at a foe on a puppet\'s board, it does not warp what the host owns', async () => {
        const { entityAt } = foeAhead();
        const h = harness(['via_seed'], { entityAt, puppet: true });
        await h.handler.throwItem('via_seed', body('player'), h.context);
        expect(h.warped).toEqual([]);
        expect(h.keys()).toContain('story.dungeon.item.no-effect');
    });
});

describe('Mix Elixir: a Linoone\'s', () => {
    function drained(entity: DungeonEntity, pp: PPTracker) {
        pp.initEntity(entity.id, entity.moves);
        for (const move of entity.moves) pp.drainPP(entity.id, move);
    }
    const total = (pp: PPTracker, id: string) => (pp.getMoveSlotsForEntity(id) ?? []).reduce((sum, s) => sum + s.currentPp, 0);

    it.each(['Linoone', 'Linoone-Galar'])('a %s gets every move\'s PP back, and +5 belly', async species => {
        const eater = body('player', species);
        const h = harness(['mix_elixir']);
        drained(eater, h.pp);
        expect(await h.handler.useItem('mix_elixir', eater, h.context)).toBe(true);
        for (const slot of h.pp.getMoveSlotsForEntity(eater.id) ?? []) expect(slot.currentPp).toBe(slot.maxPp);
        expect(h.keys()).toEqual(['dungeon.log.item.pp-all', SIDE]);
        expect(h.belly.now).toBe(50 + N);
    });

    it('anyone else (a Zigzagoon, even) drinks it for nothing but the belly', async () => {
        const eater = body('player', 'Zigzagoon');
        const h = harness(['mix_elixir']);
        drained(eater, h.pp);
        expect(await h.handler.useItem('mix_elixir', eater, h.context)).toBe(true);
        expect(total(h.pp, eater.id)).toBe(0);
        expect(h.logged[0]).toEqual(toLogLine(LOOKALIKE_LOG.nothingFor, { name: who(eater), item: 'Mix Elixir' }));
        expect(h.keys()).toEqual([LOOKALIKE_LOG.nothingFor, SIDE]);
        expect(h.count('mix_elixir')).toBe(4);
        expect(h.belly.now).toBe(50 + N);
    });

    it('works on the partner it is given to by species, not on the leader', async () => {
        const leader = body('player', 'Pikachu');
        const partner = body('ally-1', 'Linoone');
        const h = harness(['mix_elixir'], { allies: [partner] });
        drained(leader, h.pp);
        drained(partner, h.pp);
        await h.handler.useItem('mix_elixir', leader, h.context, partner.id);
        expect(total(h.pp, partner.id)).toBeGreaterThan(0);
        expect(total(h.pp, leader.id)).toBe(0);
    });

    it('is not thrown in Explorers of Sky: a teammate it reaches catches it', () => {
        expect(getItemDef('mix_elixir')!.throwable).toBeUndefined();
    });
});

describe('Gravelyrock: food for anyone, IQ for a Sudowoodo or a Bonsly', () => {
    const def = getItemDef('gravelyrock')!;
    const effect = def.effect;
    if (effect.kind !== 'lookalike' || effect.variant !== 'species-iq') throw new Error('not species-iq');
    const GRAVELYROCK_BELLY = effect.belly;

    it('fills Explorers of Sky\'s 11 (Fullness +11), and its truth says the row\'s own numbers', () => {
        expect(GRAVELYROCK_BELLY).toBe(11);
        const truth = def.lookalike!.truth;
        expect(truth).toContain(`restores ${effect.belly} belly`);
        expect(truth).toContain(`max Belly by ${effect.maxBellyRaise}`);
        expect(truth).toContain(`${effect.iq} IQ`);
        // Any eater gets the belly: the words never say another eats it for nothing.
        expect(truth).toMatch(/^Any Pokémon can eat it/);
        expect(truth).not.toMatch(/for nothing|Only a/);
    });

    it('a non-Sudowoodo gets exactly what its truth says: the belly, the max-belly raise when full, no IQ', async () => {
        const seen = iqEvents();
        const h = harness(['gravelyrock'], { belly: 30, maxBelly: 100 });
        await h.handler.useItem('gravelyrock', body('player', 'Machop'), h.context);
        expect(h.belly.now).toBe(30 + effect.belly);
        expect(h.belly.max).toBe(100);
        expect(seen).toEqual([]);
        const full = harness(['gravelyrock'], { belly: 100, maxBelly: 100 });
        await full.handler.useItem('gravelyrock', body('player', 'Machop'), full.context);
        expect(full.belly.max).toBe(100 + effect.maxBellyRaise);
        expect(speciesIqGain(effect, 'Machop')).toBe(0);
    });

    it.each(['Sudowoodo', 'Bonsly'])('a %s eats it: +11 belly and its IQ raised through the save', async species => {
        const seen = iqEvents();
        const eater = body('player', species);
        const h = harness(['gravelyrock']);
        expect(await h.handler.useItem('gravelyrock', eater, h.context)).toBe(true);
        expect(h.belly.now).toBe(50 + GRAVELYROCK_BELLY);
        expect(seen).toEqual([{ entityId: 'player', itemKey: 'gravelyrock' }]);
        expect(h.keys()).toEqual(['dungeon.log.item.heal-belly']);
        expect(h.logged[0]!.params).toEqual({ name: who(eater), item: 'Gravelyrock', amount: GRAVELYROCK_BELLY });
    });

    it('anyone else eats it for the belly alone, and is told so', async () => {
        const seen = iqEvents();
        const h = harness(['gravelyrock']);
        expect(await h.handler.useItem('gravelyrock', body('player', 'Geodude'), h.context)).toBe(true);
        expect(h.belly.now).toBe(50 + GRAVELYROCK_BELLY);
        expect(seen).toEqual([]);
        expect(h.keys()).toEqual(['dungeon.log.item.heal-belly', LOOKALIKE_LOG.nothingFor]);
    });

    it.each([['Sudowoodo'], ['Pikachu']])('eaten full by a %s, it raises max belly by 5 (the apples\' rule); no +5 side refill', async species => {
        const h = harness(['gravelyrock'], { belly: 100, maxBelly: 100 });
        await h.handler.useItem('gravelyrock', body('player', species), h.context);
        expect(h.belly.max).toBe(105);
        expect(h.belly.now).toBe(105);
        expect(h.keys()).toContain('dungeon.log.item.max-belly-raised');
        expect(h.keys()).not.toContain(SIDE);
    });

    it('not past BALANCE.maxBellyCeiling, and says no raise that did not happen', async () => {
        const h = harness(['gravelyrock'], { belly: BALANCE.maxBellyCeiling, maxBelly: BALANCE.maxBellyCeiling });
        await h.handler.useItem('gravelyrock', body('player', 'Sudowoodo'), h.context);
        expect(h.belly.max).toBe(BALANCE.maxBellyCeiling);
        expect(h.keys()).not.toContain('dungeon.log.item.max-belly-raised');
    });

    it('the save grants 10 IQ to its species and 0 to anyone else (`speciesIqGain`, the gate `gummiGainFor` asks)', () => {
        expect(speciesIqGain(effect, 'Sudowoodo')).toBe(10);
        expect(speciesIqGain(effect, 'Bonsly')).toBe(10);
        expect(speciesIqGain(effect, 'Geodude')).toBe(0);
    });
});

describe('Gone Pebble: tears, then Endure', () => {
    it.each(['Pikachu', 'Onix'])('used by a %s: the three sobbing lines, then the user Endures; nothing eaten', async species => {
        const user = body('player', species);
        const h = harness(['gone_pebble']);
        expect(await h.handler.useItem('gone_pebble', user, h.context)).toBe(true);
        expect(hasStatus(user, 'enduring')).toBe(true);
        expect(h.keys()).toEqual([...LOOKALIKE_LOG.sob, 'dungeon.log.status.enduring.applied']);
        expect(h.logged[0]!.params).toEqual({ name: who(user), item: 'Gone Pebble' });
        expect(h.belly.now).toBe(50);
        expect(h.count('gone_pebble')).toBe(4);
    });

    it('thrown, it is a rock: 10 damage, no tears and no Endure', async () => {
        const { foe, entityAt } = foeAhead();
        foe.stats.hp = 30;
        const thrower = body('player');
        const h = harness(['gone_pebble'], { entityAt });
        await h.handler.throwItem('gone_pebble', thrower, h.context);
        expect(foe.stats.hp).toBe(20);
        expect(hasStatus(foe, 'enduring')).toBe(false);
        expect(hasStatus(thrower, 'enduring')).toBe(false);
        expect(h.keys().some(key => (LOOKALIKE_LOG.sob as readonly string[]).includes(key))).toBe(false);
    });
});

describe('Wander Gummi: Blinker, and nothing a Gummi gives', () => {
    it.each(['Pikachu', 'Spinda'])('eaten by a %s: Blinker; no belly (Fullness 0) and no IQ', async species => {
        const seen = iqEvents();
        const eater = body('player', species);
        const h = harness(['wander_gummi']);
        expect(await h.handler.useItem('wander_gummi', eater, h.context)).toBe(true);
        expect(hasStatus(eater, 'blinker')).toBe(true);
        expect(h.belly.now).toBe(50);
        expect(seen).toEqual([]);
        expect(h.keys()).not.toContain('dungeon.log.item.gummi');
    });
});

describe('Reviser Seed, from the bag', () => {
    it.each(['Pikachu', 'Kecleon'])('eaten by a %s: +5 belly and nothing else', async species => {
        const eater = body('player', species);
        eater.stats.hp = 7;
        const h = harness(['reviser_seed']);
        expect(await h.handler.useItem('reviser_seed', eater, h.context)).toBe(true);
        expect(eater.stats.hp).toBe(7);
        expect(eater.statuses).toEqual([]);
        expect(h.keys()).toEqual(['dungeon.log.item.ate', SIDE]);
        expect(h.belly.now).toBe(50 + N);
        expect(h.count('reviser_seed')).toBe(4);
    });
});

describe('Reviser Seed: a faint never spends one', () => {
    afterEach(() => TestBed.resetTestingModule());

    it('the leader at 0 HP with only Reviser Seeds stays down, and keeps them', () => {
        TestBed.configureTestingModule({});
        const store = TestBed.inject(DungeonTurnStore);
        store.startDungeon();
        store.setBagCap(8);
        store.addToInventory('reviser_seed', 2);
        const grid = new EntityGrid();
        const leader = body('player');
        grid.add(leader);
        const engine = new TurnEngine(
            store as never,
            grid,
            { getTileAt: () => ({ type: 2, roomIndex: 0 }) } as never,
            leader as never,
            { getStairLocations: () => [], getItemLocations: () => [], getTrapLocations: () => [], getBuriedItemLocations: () => [] } as never,
        );
        leader.stats.hp = 0;
        expect(engine.tryReviverIntercept(leader)).toBe(false);
        expect(store.inventory().find(i => i.itemKey === 'reviser_seed')?.count).toBe(2);
        expect(leader.stats.hp).toBe(0);
    });
});

describe('Plain Seed', () => {
    it.each(['Pikachu', 'Sudowoodo'])('eaten by a %s: +5 belly, and that is all', async species => {
        const eater = body('player', species);
        eater.stats.hp = 7;
        const h = harness(['plain_seed']);
        expect(await h.handler.useItem('plain_seed', eater, h.context)).toBe(true);
        expect(h.belly.now).toBe(50 + N);
        expect(eater.stats.hp).toBe(7);
        expect(h.keys()).toEqual(['dungeon.log.item.heal-belly']);
        expect(h.logged[0]!.params).toEqual({ name: who(eater), item: 'Plain Seed', amount: N });
    });
});

describe('Dough Seed, from the bag (the floor it pays on: dough-seed.spec.ts)', () => {
    it('is eaten: the +5 belly, and the next floor armed', async () => {
        const eater = body('player');
        const h = harness(['dough_seed']);
        const arm = vi.fn(() => true);
        const context = { ...h.context, eatDoughSeed: arm } as TurnEngineContext;
        expect(await h.handler.useItem('dough_seed', eater, context)).toBe(true);
        expect(arm).toHaveBeenCalledTimes(1);
        expect(h.count('dough_seed')).toBe(4);
        expect(h.belly.now).toBe(50 + N);
        expect(h.keys()).toEqual([LOOKALIKE_LOG.dough.eaten, SIDE]);
        expect(h.logged[0]!.params).toEqual({ name: who(eater), item: 'Dough Seed' });
    });

    it('in an Aegis Cave (nothing armed) it is eaten for nothing but its belly', async () => {
        const h = harness(['dough_seed']);
        const context = { ...h.context, eatDoughSeed: () => false } as TurnEngineContext;
        expect(await h.handler.useItem('dough_seed', body('player'), context)).toBe(true);
        expect(h.count('dough_seed')).toBe(4);
        expect(h.keys()).toEqual([LOOKALIKE_LOG.dough.aegis, SIDE]);
        expect(h.logged[0]!.params).toEqual({ item: 'Dough Seed' });
    });
});
