import { vi } from 'vitest';

// EventBus wraps a Phaser EventEmitter and the real bundle cannot boot under
// jsdom: the ONE shared factory, never a hand-rolled stub.
vi.mock('phaser', async () =>
    (await import('../../../../../testing/phaser.mock')).phaserModuleMock(),
);

import { describe, expect, it } from 'vitest';
import { ItemUseHandler } from './item-use-handler';
import { PPTracker } from './pp-tracker';
import { StatusEngine, hasStatus } from './status-engine';
import { createEntityStats } from './entity-stats-factory';
import type { DungeonEntity, TurnEngineContext } from './entity-types';
import type { DungeonTurnStore } from './dungeon-turn.store';
import type { GridPosition } from '../../../../shared/types/grid';
import { BALANCE } from '../../../../shared/config/balance.config';
import {
    GUMMI_DUNGEON_BELLY,
    ITEM_REGISTRY,
    describeItem,
    fillsBellyWhenEaten,
    getItemDef,
} from '../../../../shared/config/item-registry';
import { toLogLine, type LogLine, type LogParams } from '../../../../shared/lib/log-line/log-line';

/**
 * Every berry, seed and drink eaten from the bag also fills the belly a
 * little (#5509, Explorers of Sky's "Fullness: +5", sources in
 * `BALANCE.eatenItemBelly`'s docstring).
 *
 * Once per BAG USE (`ItemUseHandler.useItem`), never inside `execute`: Nature
 * Gifter re-runs `execute` for each ally and Item Master's held-item eat is
 * an ally's. On a party floor the host resolves a berry's HP and a seed's
 * status, but the belly is this client's, so it fills before the send.
 * Thrown items fill nobody.
 */

const N = BALANCE.eatenItemBelly;
const SIDE_LINE = 'dungeon.log.item.belly-side';

function body(id: string, overrides: Partial<DungeonEntity> = {}): DungeonEntity {
    return {
        id,
        speciesName: 'Pikachu',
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

function withSkill<T extends DungeonEntity>(entity: T, skill: string): T {
    entity.stats = { ...entity.stats, iqSkills: [skill] };
    return entity;
}

interface HarnessOptions {
    belly?: number;
    maxBelly?: number;
    allies?: DungeonEntity[];
    /** Whoever stands on a tile, for a throw's flight. */
    entityAt?: (p: GridPosition) => DungeonEntity | undefined;
}

/** The real handler, status engine and PP tracker over a stub bag whose belly keeps the real cap. */
function harness(items: string[], options: HarnessOptions = {}) {
    const inventory = items.map(itemKey => ({ itemKey, count: 5 }));
    const belly = { now: options.belly ?? 50, max: options.maxBelly ?? 100 };
    const restoreBelly = vi.fn((amount: number) => {
        const before = belly.now;
        belly.now = Math.min(belly.max, belly.now + amount);
        return belly.now - before;
    });
    const store = {
        inventory: () => inventory,
        downedTeammates: () => [],
        removeFromInventory: (key: string) => {
            const entry = inventory.find(i => i.itemKey === key);
            if (entry) entry.count -= 1;
        },
        restoreBelly,
        terrainData: () => null,
        markExplored: () => undefined,
    } as unknown as DungeonTurnStore;
    const handler = new ItemUseHandler(store, new PPTracker(), new StatusEngine(() => 0.5), {
        getTileStateAt: () => undefined,
        setItemAt: () => undefined,
    });
    const logged: LogLine[] = [];
    const context = {
        addMessage: (key: string | LogLine, params?: LogParams) => void logged.push(toLogLine(key, params)),
        getEntityAt: options.entityAt ?? (() => undefined),
        isWalkable: (p: GridPosition) => p.x >= 0 && p.x < 12,
        getAllAllies: () => options.allies ?? [],
        getAllEnemies: () => [],
        isMpPuppet: () => false,
    } as unknown as TurnEngineContext;
    const sideLines = () => logged.filter(line => line.key === SIDE_LINE);
    return { handler, context, logged, belly, restoreBelly, sideLines, count: (key: string) => inventory.find(i => i.itemKey === key)?.count ?? 0 };
}

describe('BALANCE.eatenItemBelly: the side refill', () => {
    it('is Explorers of Sky\'s +5, and the Gummi\'s 20 is a BALANCE row now', () => {
        expect(N).toBe(5);
        expect(GUMMI_DUNGEON_BELLY).toBe(BALANCE.gummiDungeonBelly);
        expect(GUMMI_DUNGEON_BELLY).toBe(20);
    });

    it('covers every berry, seed and drink except a belly item and the Reviver Seeds; no food, orb or wand', () => {
        for (const def of Object.values(ITEM_REGISTRY)) {
            const edible = def.category === 'berry' || def.category === 'seed' || def.category === 'drink';
            const excluded = def.effect.kind === 'heal-belly' || def.effect.kind === 'revive';
            expect(fillsBellyWhenEaten(def), def.id).toBe(edible && !excluded);
        }
        for (const id of ['oran_berry', 'sleep_seed', 'max_elixir', 'protein', 'blast_seed']) {
            expect(fillsBellyWhenEaten(getItemDef(id)!), id).toBe(true);
        }
        for (const id of ['apple_red', 'big_apple', 'dream_juice', 'grimy_food', 'fire_gummi', 'reviver_seed', 'max_reviver_seed', 'escape_orb']) {
            expect(fillsBellyWhenEaten(getItemDef(id)!), id).toBe(false);
        }
    });

    it('is in the bag\'s Info text for a berry, a seed and a drink, and nowhere else', () => {
        const sentence = `Used in a dungeon, it also restores ${N} belly.`;
        expect(describeItem('oran_berry')).toMatch(/^Restores 100 HP\. Also crafts into [^.]+\. /);
        expect(describeItem('oran_berry')).toContain(`. ${sentence} Thrown: applies its effect to whoever it hits; flies straight and stops at walls (range 10).`);
        expect(describeItem('sleep_seed')).toContain(sentence);
        expect(describeItem('max_elixir')).toBe(`Restores all PP for every move. ${sentence}`);
        expect(describeItem('apple_red')).toBe('Restores 50 belly. Eaten with a full belly, it raises max belly by 5 for the rest of the expedition (up to 200).');
        expect(describeItem('dream_juice')).not.toContain(sentence);
        expect(describeItem('reviver_seed')).not.toContain(sentence);
    });
});

describe('eaten from the bag, solo', () => {
    it(`an Oran Berry heals and fills the belly by ${N}, said after the heal`, async () => {
        const eater = body('player');
        eater.stats.hp = 1;
        const h = harness(['oran_berry']);
        expect(await h.handler.useItem('oran_berry', eater, h.context)).toBe(true);
        expect(h.belly.now).toBe(50 + N);
        expect(h.restoreBelly).toHaveBeenCalledOnce();
        expect(h.logged.map(line => line.key)).toEqual(['dungeon.log.item.heal-hp', SIDE_LINE]);
        expect(h.sideLines()[0]!.params).toEqual({ amount: N });
    });

    it(`a Sleep Seed puts the eater to sleep and fills the belly by ${N}`, async () => {
        const eater = body('player');
        const h = harness(['sleep_seed']);
        expect(await h.handler.useItem('sleep_seed', eater, h.context)).toBe(true);
        expect(hasStatus(eater, 'sleep')).toBe(true);
        expect(h.belly.now).toBe(50 + N);
        expect(h.sideLines()).toHaveLength(1);
    });

    it(`a drink (Max Elixir) fills it by ${N} too, as EoS's drinks do`, async () => {
        const eater = body('player');
        const h = harness(['max_elixir']);
        expect(await h.handler.useItem('max_elixir', eater, h.context)).toBe(true);
        expect(h.belly.now).toBe(50 + N);
    });

    it('reports what the belly actually gained, and says nothing when it was already full', async () => {
        const eater = body('player');
        const nearly = harness(['oran_berry'], { belly: 98 });
        await nearly.handler.useItem('oran_berry', eater, nearly.context);
        expect(nearly.belly.now).toBe(100);
        expect(nearly.sideLines()[0]!.params).toEqual({ amount: 2 });

        const full = harness(['oran_berry'], { belly: 100 });
        expect(await full.handler.useItem('oran_berry', eater, full.context)).toBe(true);
        expect(full.belly.now).toBe(100);
        expect(full.sideLines()).toEqual([]);
    });

    it('leaves the belly items alone: an Apple gives its own 50 and Dream Juice its own 50, nothing extra', async () => {
        const eater = body('player');
        const apple = harness(['apple_red'], { belly: 0 });
        await apple.handler.useItem('apple_red', eater, apple.context);
        expect(apple.belly.now).toBe(50);
        expect(apple.restoreBelly).toHaveBeenCalledOnce();
        expect(apple.sideLines()).toEqual([]);

        const juice = harness(['dream_juice'], { belly: 0 });
        await juice.handler.useItem('dream_juice', eater, juice.context);
        expect(juice.belly.now).toBe(50);
        expect(juice.sideLines()).toEqual([]);
    });

    it('leaves a Gummi at its own GUMMI_DUNGEON_BELLY', async () => {
        const eater = body('player');
        const h = harness(['fire_gummi'], { belly: 0 });
        await h.handler.useItem('fire_gummi', eater, h.context);
        expect(h.belly.now).toBe(GUMMI_DUNGEON_BELLY);
        expect(h.sideLines()).toEqual([]);
    });

    it('fills the team\'s one belly when the berry is fed to a partner (Behavior (decided), as an Apple does)', async () => {
        const leader = body('player');
        const partner = body('ally-1');
        partner.stats.hp = 1;
        const h = harness(['oran_berry'], { allies: [partner] });
        expect(await h.handler.useItem('oran_berry', leader, h.context, partner.id)).toBe(true);
        expect(partner.stats.hp).toBeGreaterThan(1);
        expect(h.belly.now).toBe(50 + N);
    });

    it('fills nothing when the eat is refused: a muzzled eater keeps the berry', async () => {
        const eater = body('player', { statuses: [{ type: 'muzzled', turnsLeft: 5 }] });
        const h = harness(['oran_berry']);
        expect(await h.handler.useItem('oran_berry', eater, h.context)).toBe(false);
        expect(h.count('oran_berry')).toBe(5);
        expect(h.restoreBelly).not.toHaveBeenCalled();
    });

    it('fills nothing when nothing was spent: a Reviver Seed cannot be eaten from the bag', async () => {
        const eater = body('player');
        const h = harness(['reviver_seed']);
        expect(await h.handler.useItem('reviver_seed', eater, h.context)).toBe(false);
        expect(h.restoreBelly).not.toHaveBeenCalled();
    });
});

describe('eaten from the bag on a party floor: the host-resolved branch', () => {
    it.each(['oran_berry', 'sleep_seed'])('%s: the belly fills HERE, before the use goes to the host', async item => {
        const eater = body('player');
        eater.stats.hp = 1;
        const h = harness([item]);
        const sent: { item: string; resolve: boolean; bellyAtSend: number }[] = [];
        h.handler.partyItemsEnabled = () => true;
        h.handler.sendUse = (itemKey, _user, resolve) => void sent.push({ item: itemKey, resolve, bellyAtSend: h.belly.now });

        expect(await h.handler.useItem(item, eater, h.context)).toBe(true);
        // The host resolves the effect, so nothing healed or slept locally...
        expect(eater.stats.hp).toBe(1);
        expect(hasStatus(eater, 'sleep')).toBe(false);
        // ...but the owner-local belly filled once, before the send.
        expect(sent).toEqual([{ item, resolve: true, bellyAtSend: 50 + N }]);
        expect(h.belly.now).toBe(50 + N);
        expect(h.restoreBelly).toHaveBeenCalledOnce();
        expect(h.sideLines()).toHaveLength(1);
    });

    it('a locally-resolved eat on a party floor fills once too (Max Elixir: PP is owner-only)', async () => {
        const eater = body('player');
        const h = harness(['max_elixir']);
        const sent: boolean[] = [];
        h.handler.partyItemsEnabled = () => true;
        h.handler.sendUse = (_key, _user, resolve) => void sent.push(resolve);
        expect(await h.handler.useItem('max_elixir', eater, h.context)).toBe(true);
        expect(sent).toEqual([false]);
        expect(h.belly.now).toBe(50 + N);
    });
});

describe('the paths that are not the bag', () => {
    it('a thrown Oran Berry fills nobody\'s belly, whoever it hits', async () => {
        const foe = body('enemy-1', { position: { x: 7, y: 5 } });
        foe.stats.hp = 1;
        const h = harness(['oran_berry'], {
            entityAt: p => (p.x === foe.position.x && p.y === foe.position.y ? foe : undefined),
        });
        expect(await h.handler.throwItem('oran_berry', body('player'), h.context)).toBe(true);
        expect(h.count('oran_berry')).toBe(4);
        expect(h.restoreBelly).not.toHaveBeenCalled();
        expect(h.sideLines()).toEqual([]);
    });

    it('Nature Gifter: the leader\'s berry heals each ally that needs it, and the belly fills exactly once', async () => {
        const leader = withSkill(body('player'), 'Nature Gifter');
        leader.stats.hp = 1;
        const a = body('ally-1');
        a.stats.hp = 1;
        const b = body('ally-2');
        b.stats.hp = 1;
        const h = harness(['oran_berry'], { allies: [a, b] });
        expect(await h.handler.useItem('oran_berry', leader, h.context)).toBe(true);
        expect(a.stats.hp).toBeGreaterThan(1);
        expect(b.stats.hp).toBeGreaterThan(1);
        expect(h.restoreBelly).toHaveBeenCalledOnce();
        expect(h.belly.now).toBe(50 + N);
        expect(h.sideLines()).toHaveLength(1);
    });

    it('Item Master: an ally eating the berry it holds fills no belly', async () => {
        const ally = withSkill(body('ally-1', { heldItem: 'oran_berry' }), 'Item Master');
        ally.stats.hp = 1;
        const h = harness([]);
        expect(await h.handler.useHeldItem(ally, h.context)).toBe(true);
        expect(ally.heldItem).toBeNull();
        expect(ally.stats.hp).toBeGreaterThan(1);
        expect(h.restoreBelly).not.toHaveBeenCalled();
        expect(h.sideLines()).toEqual([]);
    });
});
