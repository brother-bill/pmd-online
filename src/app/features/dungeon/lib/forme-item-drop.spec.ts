import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BALANCE } from '../../../shared/config/balance.config';
import { DUNGEON_REGISTRY } from '../../../shared/config/dungeon-registry';
import { FUSIONS, HELD_FORMES } from '../../../shared/lib/pokemon-data';
import { formeItemDrops, formeItemMissFlag, formeItemRoll, formeItemsOfBoss, pickFormeItem, settleFormeItem, type FormeItemHost } from './forme-item-drop';

/**
 * Doc 109 §3 (owner 2026-12-29): 10% for each win after the first clear,
 * certain by the tenth, one each, and never twice for one run. Over a save
 * held in memory with the two services' own shapes.
 */

const switches = BALANCE.formeItems as { dropsEnabled: boolean };
const shipped = switches.dropsEnabled;
const maskSwitch = BALANCE.ogerponMasks as { dropsEnabled: boolean };
const shippedMasks = maskSwitch.dropsEnabled;
const megaSwitch = BALANCE.zygardeMega as { dropsEnabled: boolean };
const megaShipped = megaSwitch.dropsEnabled;
const fusionSwitch = BALANCE.fusions as { dropsEnabled: boolean };
const fusionShipped = fusionSwitch.dropsEnabled;
beforeEach(() => void (switches.dropsEnabled = maskSwitch.dropsEnabled = megaSwitch.dropsEnabled = fusionSwitch.dropsEnabled = true));
afterEach(() => {
    switches.dropsEnabled = shipped;
    maskSwitch.dropsEnabled = shippedMasks;
    megaSwitch.dropsEnabled = megaShipped;
    fusionSwitch.dropsEnabled = fusionShipped;
});

const CAVERN = { dungeonId: 'magma-cavern', species: 'Groudon' };
const FOREST = { dungeonId: 'uproar-forest', species: 'Ogerpon' };
const MASKS = ['wellspring_mask', 'hearthflame_mask', 'cornerstone_mask'];
const seedWhere = (dungeonId: string, hit: boolean, from = 1): number => {
    for (let seed = from; ; seed++) if (formeItemRoll(seed, dungeonId) < BALANCE.formeItems.dropChance === hit) return seed;
};
/** `count` run seeds whose roll misses, each its own. */
const missingSeeds = (count: number, dungeonId = CAVERN.dungeonId): number[] => {
    const seeds: number[] = [];
    for (let seed = 1; seeds.length < count; seed++) if (formeItemRoll(seed, dungeonId) >= BALANCE.formeItems.dropChance) seeds.push(seed);
    return seeds;
};

function save() {
    let storyFlags: Record<string, boolean> = { 'some.other.flag': true };
    const bag: { itemId: string; qty: number }[] = [];
    const storage: { itemId: string; qty: number }[] = [];
    const roster: { heldItem: string | null }[] = [{ heldItem: null }];
    /** The ledger: a grant id is paid once. */
    const ledger = new Map<string, { itemId: string; queued: boolean }>();
    const host = {
        save: {
            getProfile: async () => ({ storyFlags }),
            mutateProfile: async (mutate: (current: { storyFlags: typeof storyFlags }) => { patch: { storyFlags?: typeof storyFlags } }) => {
                storyFlags = mutate({ storyFlags }).patch.storyFlags ?? storyFlags;
            },
            getBag: async () => bag,
            getStorage: async () => storage,
            getRoster: async () => roster,
        },
        grants: {
            grant: async ({ id, itemId }: { id: string; itemId: string }) => {
                if (!ledger.has(id)) ledger.set(id, { itemId, queued: true });
                return 'pending';
            },
            owed: async () => [...ledger].filter(([, row]) => row.queued).map(([id, row]) => ({ id, ...row })),
            outcomeOf: async (id: string) => (ledger.get(id)?.queued === false ? 'bag' : null),
        },
    } as unknown as FormeItemHost;
    return {
        host, bag, storage, roster, ledger,
        flags: () => Object.keys(storyFlags),
        win: (runSeed: number, carried: { itemId: string }[] = [], where = CAVERN) =>
            settleFormeItem(host, { ...where, runSeed, carried }),
        /** The square hands over what is owed. */
        deliver: () => {
            for (const row of ledger.values()) {
                if (row.queued) bag.push({ itemId: row.itemId, qty: 1 });
                row.queued = false;
            }
        },
    };
}

describe('the places and the odds', () => {
    it('every item is one boss’s, in one dungeon', () => {
        for (const row of HELD_FORMES) {
            expect(formeItemsOfBoss(row.species)).toContain(row.itemId);
            if (!row.mask) expect(formeItemsOfBoss(row.species)).toHaveLength(1);
            expect(DUNGEON_REGISTRY.filter(def => def.boss.species === row.species), row.species).toHaveLength(1);
        }
        expect(formeItemsOfBoss('Mewtwo')).toEqual([]);
        expect(formeItemsOfBoss('Ogerpon')).toEqual(MASKS);
        expect(DUNGEON_REGISTRY.find(def => def.boss.species === 'Ogerpon')!.id).toBe(FOREST.dungeonId);
    });

    it('ships on, at 10% a win and certain by the tenth', () => {
        expect(shipped).toBe(true);
        expect(BALANCE.formeItems).toMatchObject({ dropChance: 0.1, certainByWin: 10 });
        expect(formeItemDrops(0, 0.0999)).toBe(true);
        expect(formeItemDrops(0, 0.1)).toBe(false);
        expect(formeItemDrops(8, 0.99)).toBe(false);
        expect(formeItemDrops(9, 0.99)).toBe(true);
    });

    it('needs 6.5 wins on average, and 7 for half the players (doc 109 §3)', () => {
        const runs = 20_000;
        const wins: number[] = [];
        for (let player = 0, seed = 1; player < runs; player++) {
            let win = 1;
            while (!formeItemDrops(win - 1, formeItemRoll(seed++, CAVERN.dungeonId))) win++;
            wins.push(win);
        }
        expect(wins.reduce((a, b) => a + b, 0) / runs).toBeCloseTo(6.5, 0);
        expect(Math.max(...wins)).toBe(10);
        expect(wins.sort((a, b) => a - b)[runs / 2]).toBe(7);
    });

    it('is a roll of its own: not the boss offer’s, and another in each dungeon', () => {
        expect(formeItemRoll(77, 'magma-cavern')).toBe(formeItemRoll(77, 'magma-cavern'));
        expect(formeItemRoll(77, 'magma-cavern')).not.toBe(formeItemRoll(77, 'stormy-sea'));
    });
});

describe('the Zygardite (doc 114 §4)', () => {
    const SOUTHERN = { dungeonId: 'southern-cavern', species: 'Zygarde' };

    it('ships off behind a switch of its own, which waits for Complete Zygarde', () => {
        expect(megaShipped).toBe(false);
        expect(megaShipped && !BALANCE.zygardeComplete.enabled).toBe(false);
        megaSwitch.dropsEnabled = false;
        expect(formeItemsOfBoss('Zygarde')).toEqual([]);
        expect(formeItemsOfBoss('Groudon')).toEqual(['red_orb']);
        [switches.dropsEnabled, megaSwitch.dropsEnabled] = [false, true];
        expect(formeItemsOfBoss('Zygarde')).toEqual(['zygardite']);
        expect(formeItemsOfBoss('Groudon')).toEqual([]);
    });

    it('off, a win drops nothing and counts nothing', async () => {
        megaSwitch.dropsEnabled = false;
        const s = save();
        for (const hit of [true, false]) expect(await s.win(seedWhere(SOUTHERN.dungeonId, hit), [], SOUTHERN)).toBeNull();
        expect([s.ledger.size, s.flags()]).toEqual([0, ['some.other.flag']]);
    });

    it('on, it drops on a hit, and on the tenth win without one', async () => {
        expect(await save().win(seedWhere(SOUTHERN.dungeonId, true), [], SOUTHERN)).toBe('zygardite');
        const s = save();
        const seeds = missingSeeds(10, SOUTHERN.dungeonId);
        for (const seed of seeds.slice(0, 9)) expect(await s.win(seed, [], SOUTHERN)).toBeNull();
        expect(await s.win(seeds[9], [], SOUTHERN)).toBe('zygardite');
    });
});

describe('the fusion tools (doc 113 §3)', () => {
    const BOSSES = [
        ['Kyurem', 'vast-ice-mountain', 'dna_splicers'],
        ['Solgaleo', 'solar-cave', 'n_solarizer'],
        ['Lunala', 'moonlit-courtyard', 'n_lunarizer'],
    ] as const;

    it.each(BOSSES)('%s, the boss of one dungeon, drops one item', (species, dungeonId, itemId) => {
        expect(formeItemsOfBoss(species)).toEqual([itemId]);
        expect(DUNGEON_REGISTRY.filter(def => def.boss.species === species).map(def => def.id)).toEqual([dungeonId]);
    });

    it('come from no other boss: not from the partners’ own, nor from Necrozma', () => {
        expect(new Set(FUSIONS.map(row => row.itemId))).toEqual(new Set(BOSSES.map(([, , itemId]) => itemId)));
        for (const species of ['Zekrom', 'Reshiram', 'Necrozma']) expect(formeItemsOfBoss(species), species).toEqual([]);
    });

    it.each(BOSSES)('ship off behind a switch of their own, and off, a win over %s drops and counts nothing', async (species, dungeonId) => {
        expect(fusionShipped).toBe(false);
        fusionSwitch.dropsEnabled = false;
        expect(formeItemsOfBoss(species)).toEqual([]);
        expect(formeItemsOfBoss('Groudon')).toEqual(['red_orb']);
        const s = save();
        for (const hit of [true, false]) expect(await s.win(seedWhere(dungeonId, hit), [], { dungeonId, species })).toBeNull();
        expect([s.ledger.size, s.flags()]).toEqual([0, ['some.other.flag']]);
    });

    it('need no other switch', () => {
        switches.dropsEnabled = maskSwitch.dropsEnabled = megaSwitch.dropsEnabled = false;
        for (const [species, , itemId] of BOSSES) expect(formeItemsOfBoss(species)).toEqual([itemId]);
    });

    it.each(BOSSES)('on, %s’s drops on a hit, and on the tenth win without one, and then no more', async (species, dungeonId, itemId) => {
        const where = { dungeonId, species };
        expect(await save().win(seedWhere(dungeonId, true), [], where)).toBe(itemId);
        const s = save();
        const seeds = missingSeeds(10, dungeonId);
        for (const seed of seeds.slice(0, 9)) expect(await s.win(seed, [], where)).toBeNull();
        expect(await s.win(seeds[9], [], where)).toBe(itemId);
        s.deliver();
        expect(await s.win(seedWhere(dungeonId, true), [], where)).toBeNull();
        expect(s.flags()).toEqual(['some.other.flag']);
    });
});

describe('settling a win', () => {
    it('gives nothing while the switch is off, and counts nothing', async () => {
        switches.dropsEnabled = false;
        const s = save();
        expect(await s.win(seedWhere(CAVERN.dungeonId, true))).toBeNull();
        expect(await s.win(seedWhere(CAVERN.dungeonId, false))).toBeNull();
        expect(s.ledger.size).toBe(0);
        expect(s.flags()).toEqual(['some.other.flag']);
    });

    it('ten wins without a drop always give one on the tenth, and the count is cleared', async () => {
        const s = save();
        const seeds = missingSeeds(10);
        for (const seed of seeds.slice(0, 9)) expect(await s.win(seed)).toBeNull();
        expect(s.flags()).toHaveLength(10);
        expect(await s.win(seeds[9])).toBe('red_orb');
        expect([...s.ledger.values()]).toEqual([{ itemId: 'red_orb', queued: true }]);
        expect(s.flags()).toEqual(['some.other.flag']);
    });

    it('a reload between the win and the reward counts the win once, and pays it once', async () => {
        const s = save();
        const seeds = missingSeeds(10);
        // The settlement runs again on the same run after every reload.
        for (const seed of seeds.slice(0, 9)) for (let i = 0; i < 3; i++) expect(await s.win(seed)).toBeNull();
        expect(s.flags()).toHaveLength(10);
        expect(await s.win(seeds[9])).toBe('red_orb');
        // Reloaded before the results: owed, so no second one and no new count.
        expect(await s.win(seeds[9])).toBeNull();
        s.deliver();
        expect(await s.win(seeds[9])).toBeNull();
        expect(s.ledger.size).toBe(1);
        expect(s.flags()).toEqual(['some.other.flag']);
    });

    it('a page that closed after the grant and before the flags went starts no new count', async () => {
        const s = save();
        const [a, b] = missingSeeds(2);
        await s.win(a);
        await s.host.grants.grant({ id: `forme-item:${CAVERN.dungeonId}:${b}`, itemId: 'red_orb' });
        expect(await s.win(b)).toBeNull();
        expect(s.flags()).toEqual(['some.other.flag']);
    });

    it('one each, wherever it is; gone, it can drop again', async () => {
        const hit = seedWhere(CAVERN.dungeonId, true);
        const carried = save();
        expect(await carried.win(hit, [{ itemId: 'red_orb' }])).toBeNull();
        const bagged = save();
        bagged.bag.push({ itemId: 'red_orb', qty: 1 });
        expect(await bagged.win(hit)).toBeNull();
        const stored = save();
        stored.storage.push({ itemId: 'red_orb', qty: 0 });
        expect(await stored.win(hit)).toBeNull();
        const held = save();
        held.roster.push({ heldItem: 'red_orb' });
        expect(await held.win(hit)).toBeNull();
        held.roster.pop();
        expect(await held.win(hit)).toBe('red_orb');
    });

    it('each boss has its own count', async () => {
        const s = save();
        for (const seed of missingSeeds(9)) await s.win(seed);
        const other = missingSeeds(1, 'stormy-sea')[0];
        expect(await s.win(other, [], { dungeonId: 'stormy-sea', species: 'Kyogre' })).toBeNull();
        expect(s.flags()).toContain(formeItemMissFlag('stormy-sea', other));
        expect(s.flags()).toHaveLength(11);
    });

    it('a boss with no item leaves the save alone', async () => {
        const s = save();
        expect(await s.win(1, [], { dungeonId: 'mt-thunder', species: 'Zapdos' })).toBeNull();
        expect(s.flags()).toEqual(['some.other.flag']);
    });

    it('a party shares the roll: whoever lacks the item gets one on the same win', async () => {
        const [host, guest] = [save(), save()];
        host.roster[0].heldItem = 'red_orb';
        const hit = seedWhere(CAVERN.dungeonId, true);
        expect(await host.win(hit)).toBeNull();
        expect(await guest.win(hit)).toBe('red_orb');
    });
});

describe('Ogerpon’s masks (doc 109 §11)', () => {
    const hits = (count: number): number[] => {
        const seeds: number[] = [];
        for (let seed = 1; seeds.length < count; seed = seeds.at(-1)! + 1) seeds.push(seedWhere(FOREST.dungeonId, true, seed));
        return seeds;
    };

    it('ship off behind a switch of their own, which leaves the other five as they are', async () => {
        expect(shippedMasks).toBe(false);
        maskSwitch.dropsEnabled = false;
        const s = save();
        expect(await s.win(hits(1)[0], [], FOREST)).toBeNull();
        expect(await s.win(missingSeeds(1, FOREST.dungeonId)[0], [], FOREST)).toBeNull();
        expect(s.flags()).toEqual(['some.other.flag']);
        expect(await s.win(seedWhere(CAVERN.dungeonId, true))).toBe('red_orb');
        // And the other way round.
        maskSwitch.dropsEnabled = true;
        switches.dropsEnabled = false;
        expect(MASKS).toContain(await s.win(hits(1)[0], [], FOREST));
        expect(await save().win(seedWhere(CAVERN.dungeonId, true))).toBeNull();
    });

    it('come one at a time, each one the player lacks, and then no more', async () => {
        const s = save();
        const got: (string | null)[] = [];
        for (const seed of hits(5)) {
            got.push(await s.win(seed, [], FOREST));
            s.deliver();
        }
        expect(got.slice(0, 3).sort()).toEqual([...MASKS].sort());
        expect(got.slice(3)).toEqual([null, null]);
        // With all three, a win that drops nothing is not counted either.
        expect(await s.win(missingSeeds(1, FOREST.dungeonId)[0], [], FOREST)).toBeNull();
        expect(s.flags()).toEqual(['some.other.flag']);
        // One lost: that one, and only that one, can come again.
        s.bag.splice(s.bag.findIndex(row => row.itemId === 'hearthflame_mask'), 1);
        expect(await s.win(hits(6)[5], [], FOREST)).toBe('hearthflame_mask');
    });

    it('each is certain by the tenth win without one, and the count starts again after it', async () => {
        const s = save();
        const seeds = missingSeeds(30, FOREST.dungeonId);
        for (let mask = 0; mask < 3; mask++) {
            for (const seed of seeds.slice(mask * 10, mask * 10 + 9)) expect(await s.win(seed, [], FOREST)).toBeNull();
            expect(s.flags()).toHaveLength(10);
            expect(MASKS).toContain(await s.win(seeds[mask * 10 + 9], [], FOREST));
            expect(s.flags()).toEqual(['some.other.flag']);
            s.deliver();
        }
        expect(new Set(s.bag.map(row => row.itemId))).toEqual(new Set(MASKS));
    });

    it('a run settled again gives no second mask and starts no count, owed or paid', async () => {
        const s = save();
        const seeds = missingSeeds(10, FOREST.dungeonId);
        for (const seed of seeds.slice(0, 9)) await s.win(seed, [], FOREST);
        expect(MASKS).toContain(await s.win(seeds[9], [], FOREST));
        expect(await s.win(seeds[9], [], FOREST)).toBeNull();
        s.deliver();
        expect(await s.win(seeds[9], [], FOREST)).toBeNull();
        expect(s.ledger.size).toBe(1);
        expect(s.flags()).toEqual(['some.other.flag']);
    });

    it('a party shares the roll, and each player gets one they lack', async () => {
        const seed = hits(1)[0];
        const first = pickFormeItem(MASKS, seed, FOREST.dungeonId);
        const [host, guest] = [save(), save()];
        host.roster[0].heldItem = first;
        expect(await guest.win(seed, [], FOREST)).toBe(first);
        const other = await host.win(seed, [], FOREST);
        expect(MASKS.filter(mask => mask !== first)).toContain(other);
    });

    it('each mask is as likely as the others', () => {
        const count = new Map<string, number>();
        for (let seed = 1; seed <= 9000; seed++) {
            const mask = pickFormeItem(MASKS, seed, FOREST.dungeonId);
            count.set(mask, (count.get(mask) ?? 0) + 1);
        }
        for (const mask of MASKS) expect(count.get(mask)! / 9000, mask).toBeCloseTo(1 / 3, 1);
    });
});
